import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { ActEdit } from '../../core/edit/act-entry.ts'
import type { ActDetails, ActList } from '../../core/edit/acts.ts'
import type { TreeHistory } from '../../core/edit/changes.ts'
import type { CompactTree } from '../../core/tree/compact.ts'
import type { RecordEdit } from '../../core/edit/edit.ts'
import { displayName } from '../../core/text/names.ts'
import type { PersonDetails } from '../../core/tree/person-details.ts'
import type { PhotoEdit } from '../../core/edit/photos.ts'
import type { RelativeEdit } from '../../core/edit/relatives.ts'
import { buildSearchIndex, searchPeople } from '../../core/tree/search.ts'
import type { EditAnswer, ExportJob, ExportResult, ImportJob, ImportReport, MergeKind, MergePage, PersonSummary, TreeSummary } from '../../core/tree/trees.ts'
import { createApp } from '../../server/app.ts'
import type { AppDatabase } from '../../server/db/database.ts'
import { startServices, type ServiceOptions } from '../../server/start.ts'
import { PRINT_CONTENTS } from '../../core/print/print.ts'
import { tinyJpeg } from './family.ts'

export const temporaryFolder = () => mkdtempSync(join(tmpdir(), 'genealogie-'))

/** Tables qui portent des données d'arbre, avec leur colonne d'identifiant d'arbre. */
export const TREE_TABLES = [
  'imports', 'records', 'individuals', 'names', 'events', 'family_members', 'associations', 'exemptions', 'place_positions', 'media_files', 'unreadable_lines', 'shares', 'changes', 'change_records', 'import_bases', 'tree_snapshots', 'claude_token_trees',
  'proposal_sessions', 'proposals', 'downloads', 'readings', 'cases', 'check_exceptions', 'check_limits', 'duplicate_exceptions', 'person_links',
] as const

/** Demande d'impression, avec tout le contenu possible. */
export const printing = (subject: unknown) => ({ subject, paper: 'a4', textSize: 'normal', contents: PRINT_CONTENTS })

/** Formulaire d'envoi d'une photo, comme celui du navigateur. */
export function photoForm(fields: Record<string, string | Uint8Array>): FormData {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.set(key, typeof value === 'string' ? value : new File([Buffer.from(value)], 'photo.jpg', { type: 'image/jpeg' }))
  return form
}

/** L'application complète, sans réseau, dans un dossier provisoire. */
export async function startTestServer(options: ServiceOptions & { dataDir?: string } = {}) {
  const { dataDir = temporaryFolder(), ...serviceOptions } = options
  const { db, api, jobs } = await startServices(dataDir, serviceOptions)
  const app = createApp({ dataDir, webDir: dataDir, api, publicUrl: serviceOptions.access?.mode === 'google' ? serviceOptions.access.publicUrl : undefined })

  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await app.request(`/api${path}`, {
      method,
      headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : undefined }
  }
  const createTree = async (name = 'Arbre fictif'): Promise<number> =>
    ((await call('POST', '/trees', { name, color: 'teal' })).body as TreeSummary).id
  const tree = async (id: number) => (await call('GET', `/trees/${id}`)).body as TreeSummary
  const upload = (id: number, content: string | Uint8Array, name = 'arbre.ged') =>
    app.request(`/api/trees/${id}/import?name=${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: Buffer.from(content),
    })
  /** Attend que l'import s'arrête : terminé (null), refusé ou à confirmer. */
  const settle = async (id: number): Promise<ImportJob | null> => {
    for (;;) {
      const { job } = await tree(id)
      if (job?.state !== 'queued' && job?.state !== 'running') return job
      await wait(10)
    }
  }
  const importFile = async (id: number, content: string | Uint8Array, name?: string) => {
    await upload(id, content, name)
    return settle(id)
  }
  const confirm = async (id: number, answers = {}, choices = {}) => {
    await call('POST', `/trees/${id}/import/confirm`, { answers, choices })
    return settle(id)
  }
  /** Points à regarder avant de confirmer un réimport. */
  const points = async (id: number, kind: MergeKind) => (await call('GET', `/trees/${id}/import/changes?kind=${kind}`)).body as MergePage
  /** Remet l'arbre comme avant son dernier réimport. */
  const goBack = async (id: number) => {
    const { status } = await call('POST', `/trees/${id}/import/restore`)
    return { status, job: await settle(id) }
  }
  const compact = async (id: number) => (await call('GET', `/trees/${id}/compact`)).body as CompactTree
  /** Recherche dans un arbre, comme le fait le navigateur. */
  const people = async (id: number, search = ''): Promise<PersonSummary[]> =>
    searchPeople(buildSearchIndex((await compact(id)).people), search, 20).results.map(({ person }) => ({
      id: person.id, name: displayName(person), life: person.life ?? '',
    }))
  const details = async (id: number, personId: number) =>
    (await call('GET', `/trees/${id}/people/${personId}`)).body as PersonDetails
  const mark = (id: number, personId: number, field: string, isMarked = true) =>
    call(isMarked ? 'PUT' : 'DELETE', `/trees/${id}/people/${personId}/exemptions/${field}`)
  const markMany = (id: number, body: unknown) => call('POST', `/trees/${id}/exemptions`, body)
  const locate = (id: number, place: string, position: unknown, isApproximate?: unknown) => call('PUT', `/trees/${id}/places`, { place, position, isApproximate })
  /** Modifie une personne, ou l'une de ses unions, comme le fait sa fiche. */
  const edit = async (id: number, personId: number, change: RecordEdit, rank = 0) => {
    const { recordId, revision } = (await details(id, personId)).editable![rank]!
    return call('POST', `/trees/${id}/records/${recordId}/edits`, { revision, edit: change })
  }
  /** Ajoute, relie, détache ou supprime une personne, comme le fait sa fiche. */
  const relate = async (id: number, change: RelativeEdit) =>
    call('POST', `/trees/${id}/relatives`, { version: (await tree(id)).version, edit: change })
  const sendForm = async (path: string, fields: Record<string, string | Uint8Array>, headers: Record<string, string> = {}) => {
    const response = await app.request(`/api${path}`, { method: 'POST', headers, body: photoForm(fields) })
    return { status: response.status, body: (await response.json()) as EditAnswer & { error?: string } }
  }
  const addPhoto = (id: number, personId: number, caption = '', photo: Uint8Array = tinyJpeg()) =>
    sendForm(`/trees/${id}/people/${personId}/photos`, { photo, caption })
  /** Choisit un portrait, ou change les photos d'une personne, comme le fait sa fiche. */
  const choosePortrait = async (id: number, personId: number, recordId: number, photo: Uint8Array = tinyJpeg()) =>
    sendForm(`/trees/${id}/people/${personId}/portrait`, {
      photo, revision: (await details(id, personId)).editable![0]!.revision, recordId: String(recordId), left: '0', top: '10', size: '200',
    })
  const editPhotos = async (id: number, personId: number, change: PhotoEdit) =>
    call('POST', `/trees/${id}/people/${personId}/photo-edits`, { revision: (await details(id, personId)).editable![0]!.revision, edit: change })
  /** Saisit, complète ou supprime un acte, comme le font ses écrans. */
  const saveAct = async (id: number, change: ActEdit, images: Uint8Array[] = [], version?: string) => {
    const form = photoForm({ edit: JSON.stringify(change), version: version ?? (await tree(id)).version! })
    for (const image of images) form.append('photo', new File([Buffer.from(image)], 'acte.jpg', { type: 'image/jpeg' }))
    const response = await app.request(`/api/trees/${id}/acts`, { method: 'POST', body: form })
    return { status: response.status, body: (await response.json()) as EditAnswer & { error?: string } }
  }
  const acts = async (id: number) => (await call('GET', `/trees/${id}/acts`)).body as ActList
  const act = async (id: number, actId: number) => (await call('GET', `/trees/${id}/acts/${actId}`)).body as ActDetails
  const history = async (id: number, personId?: number) =>
    (await call('GET', `/trees/${id}/changes${personId === undefined ? '' : `?person=${personId}`}`)).body as TreeHistory
  const undo = (id: number, changeId: number) => call('POST', `/trees/${id}/changes/${changeId}/undo`)
  const report = async (id: number) => (await call('GET', `/trees/${id}/report`)).body as ImportReport
  /** Prépare un export, attend qu'il soit prêt et le télécharge. */
  const exportTree = async (id: number, format = 'gdz', branch: unknown = { kind: 'all' }): Promise<{ content: Uint8Array; result: ExportResult; headers: Headers }> => {
    const answer = await call('POST', `/trees/${id}/export`, { format, branch })
    if (answer.status !== 202) throw new Error(`Export refusé : ${answer.status}`)
    for (;;) {
      const job = (await call('GET', `/trees/${id}/export`)).body as ExportJob
      if (job.state === 'failed') throw new Error(job.message)
      if (job.state === 'ready') {
        const response = await app.request(`/api/trees/${id}/export/${job.id}`)
        return { content: new Uint8Array(await response.arrayBuffer()), result: job.result, headers: response.headers }
      }
      await wait(10)
    }
  }
  /** Prépare un document à imprimer, comme le fait son écran. */
  const print = (id: number, subject: unknown, more: object = {}) => app.request(`/api/trees/${id}/print`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...printing(subject), ...more }),
  })
  return {
    dataDir, db, jobs, exportTree, print, api, app, call, createTree, tree, compact, people, details, mark, markMany, locate, edit, relate, sendForm, addPhoto, choosePortrait, editPhotos, saveAct, acts, act, history, undo, report, upload, settle, importFile, confirm, points, goBack,
    close: () => {
      db.$client.close()
      rmSync(dataDir, { recursive: true, force: true })
    },
  }
}

export type TestServer = Awaited<ReturnType<typeof startTestServer>>

/** Toutes les lignes d'un arbre, pour comparer la base avant et après. */
export function dumpTree(db: AppDatabase, treeId: number) {
  const rows = Object.fromEntries(
    TREE_TABLES.map((table) => [table, db.$client.prepare(`SELECT * FROM ${table} WHERE tree_id = ? ORDER BY 1, 2, 3`).all(treeId)]),
  )
  return { ...rows, trees: db.$client.prepare('SELECT * FROM trees WHERE id = ?').all(treeId) }
}

/** Empreinte de chaque fichier d'un dossier. Les chemins s'écrivent avec « / », Windows compris. */
export function hashFiles(folder: string): Record<string, string> {
  if (!existsSync(folder)) return {}
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
  return Object.fromEntries(
    files
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [path.slice(folder.length).replaceAll('\\', '/'), createHash('sha256').update(readFileSync(path)).digest('hex')]),
  )
}

/** Tout ce qu'un arbre laisse sur le disque et dans la base. */
export const snapshot = ({ db, dataDir }: Pick<TestServer, 'db' | 'dataDir'>, treeId: number) => ({
  rows: dumpTree(db, treeId),
  files: hashFiles(join(dataDir, 'trees', String(treeId))),
})
