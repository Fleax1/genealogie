import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompactTree } from '../../core/tree/compact.ts'
import { HIDDEN_NAME } from '../../core/text/names.ts'
import type { PersonDetails } from '../../core/tree/person-details.ts'
import { canModify, canPropose, seesActs, type Download, type Share } from '../../core/sharing/sharing.ts'
import type { ExportJob, GlobalSearchResults, TreeSummary } from '../../core/tree/trees.ts'
import { branchArchive, OUTSIDE } from '../../tests/support/branch.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { readPdf } from '../../tests/support/pdf.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'
import { readArchive } from '../gedcom/archive.ts'
import { openTree } from './access.ts'

const profile = { sub: 'google-cousine', email: 'cousine@example.com' }
let server: TestServer
let owner: Browser
let guest: Browser
let id: number
/** Numéro de chaque personne, par prénom. */
let who: Record<string, number>

const get = async <T>(one: Browser, path: string) => (await (await one.request('GET', `/api${path}`)).json()) as T
const statusOf = async (one: Browser, method: string, path: string, body?: unknown) => (await one.request(method, `/api${path}`, body)).status
const idsOf = (kind: string) => (server.db.$client.prepare('SELECT id FROM records WHERE tree_id = ? AND kind = ? ORDER BY position').all(id, kind) as { id: number }[]).map((row) => row.id)
const invite = (more: object = {}) =>
  owner.request('POST', `/api/trees/${id}/shares`, { email: profile.email, role: 'reader', seesLiving: true, canDownload: true, branch: { kind: 'ancestors', personId: who.Luc }, ...more })
const sharesOf = () => get<Share[]>(owner, `/trees/${id}/shares`)
const change = async (body: object) => statusOf(owner, 'PATCH', `/trees/${id}/shares/${(await sharesOf())[0]!.userId}`, body)
const treeOf = (one: Browser) => get<CompactTree>(one, `/trees/${id}/compact`)
const namesOf = async (one: Browser) => (await treeOf(one)).people.map(({ given }) => given)

beforeEach(async () => {
  server = await startTestServer({ access })
  owner = new Browser(server)
  await owner.signIn(ownerProfile)
  id = ((await (await owner.request('POST', '/api/trees', { name: 'Arbre fictif', color: 'teal' })).json()) as TreeSummary).id
  await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=a.gdz`, {
    method: 'POST', headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: owner.cookie, 'content-type': 'application/octet-stream' }, body: Buffer.from(branchArchive),
  })
  await vi.waitFor(async () => expect((await get<TreeSummary>(owner, `/trees/${id}`)).import).not.toBeNull(), { timeout: 5000 })
  who = Object.fromEntries((await treeOf(owner)).people.map((person) => [person.given, person.id]))
  await owner.request('PATCH', `/api/trees/${id}`, { rootId: who.Octave })
  expect((await invite()).status).toBe(201)
  guest = new Browser(server)
  await guest.signIn(profile)
})
afterEach(() => {
  vi.unstubAllGlobals()
  server.close()
})

describe('ce que reçoit un invité d’une branche', () => {
  it('aucune réponse ne parle de quelqu’un en dehors', async () => {
    const paths = [
      '/session', '/account', '/trees', `/trees/${id}`, `/trees/${id}/compact`, ...Object.values(who).map((one) => `/trees/${id}/people/${one}`),
      ...['basile', 'zelie', 'octave', 'nina', 'temoin', 'ecartee', '1912', ''].map((q) => `/search?q=${q}`),
    ]
    const texts = async (one: Browser) => Promise.all(paths.map(async (path) => (await one.request('GET', `/api${path}`)).text()))
    // Le même parcours, par le propriétaire, montre que le contrôle cherche bien les bons mots.
    expect((await texts(owner)).filter((text) => OUTSIDE.test(text)).length).toBeGreaterThan(8)
    for (const [rank, text] of (await texts(guest)).entries()) expect([paths[rank], OUTSIDE.exec(text)]).toEqual([paths[rank], null])
  })

  it('l’arbre contient la branche, et ne laisse aucun numéro du reste', async () => {
    const { people, families, places } = await treeOf(guest)
    expect(people.map(({ given }) => given)).toEqual(['Paul', 'Anne', 'Jean', 'Rose', 'Gaspard', 'Luc'])
    expect(families).toHaveLength(3)
    const outside = ['Basile', 'Zélie', 'Octave', 'Nina'].map((name) => who[name]!)
    const cited = new Set(families.flatMap(({ id: family, partners, children }) => [family, ...partners, ...children]))
    expect([...outside, ...idsOf('FAM').slice(3)].filter((one) => cited.has(one))).toEqual([])
    expect(places).toEqual(['Vieuxbourg', 'Testigny'])
    expect(people[0]!.signs).toBeUndefined()
  })

  it('une personne en dehors n’existe pas, et ses images non plus', async () => {
    for (const name of ['Basile', 'Zélie', 'Octave', 'Nina']) {
      const response = await guest.request('GET', `/api/trees/${id}/people/${who[name]}`)
      expect([name, response.status, await response.json()]).toEqual([name, 404, { error: 'Cette personne n’est pas dans l’arbre.' }])
      expect(await statusOf(guest, 'GET', `/trees/${id}/people/${who[name]}/portrait`)).toBe(404)
    }
    const images = (one: Browser) => Promise.all(idsOf('OBJE').map((media) => statusOf(one, 'GET', `/trees/${id}/media/${media}/0`)))
    expect(await images(owner)).toEqual([200, 200, 200, 200])
    expect(await images(guest)).toEqual([200, 404, 404, 404])
  })

  it('les fiches gardent ce qui ne parle que de la branche', async () => {
    const paul = await get<PersonDetails>(guest, `/trees/${id}/people/${who.Paul}`)
    expect(paul.isPartial).toBe(true)
    expect(paul.about.notes.map(({ text }) => text)).toEqual(['Il aimait la forêt.'])
    expect(paul.events.map(({ tag, value }) => value ?? tag).sort()).toEqual(['BIRT', 'DEAT', 'MARR', 'menuisier'])
    expect([paul.associates, paul.appearances]).toEqual([[], []])
    expect(paul.events[0]!.citations).toMatchObject([{ title: 'Registre de Vieuxbourg' }])
  })

  it('le résumé part de la personne choisie et ne compte que la branche', async () => {
    const summary = await get<TreeSummary>(guest, `/trees/${id}`)
    expect(summary.root).toMatchObject({ id: who.Luc, name: 'Luc Témoin' })
    expect(summary.import).toMatchObject({ individuals: 6, families: 3, sources: 1, media: 1 })
    expect(summary.access).toEqual({ role: 'reader', seesLiving: true, canDownload: true, branch: { kind: 'ancestors', personId: who.Luc } })
    expect((await get<GlobalSearchResults>(guest, '/search?q=temoin')).results.map(({ name }) => name).sort()).toEqual(['Jean Témoin', 'Luc Témoin', 'Paul Témoin'])
  })

  it('les actes, l’historique, les propositions et toute écriture restent fermés', async () => {
    const act = idsOf('SOUR')[0]
    const reads = ['acts', `acts/${act}`, 'changes', 'proposals', 'drafts', 'checks', 'duplicates', `merges/${who.Paul}/${who.Jean}`, 'shares', 'downloads', 'report', 'readings', 'cases', 'citations']
    for (const path of reads) expect([path, await statusOf(guest, 'GET', `/trees/${id}/${path}`)]).toEqual([path, 403])
    const open = ['/trees/:treeId/export', '/trees/:treeId/print']
    for (const { method, path } of server.api.routes) {
      if (!path.startsWith('/trees/:treeId') || ['ALL', 'GET'].includes(method) || open.includes(path)) continue
      const url = path.replace(':treeId', String(id)).replace(':personId', String(who.Paul)).replace(/:\w+/g, '1')
      expect([method, path, await statusOf(guest, method, url, {})]).toEqual([method, path, 403])
    }
  })
})

describe('fichiers et documents', () => {
  async function exportAs(one: Browser, format: string, branch: unknown = { kind: 'all' }): Promise<string> {
    expect(await statusOf(one, 'POST', `/trees/${id}/export`, { format, branch })).toBe(202)
    let job = await get<ExportJob>(one, `/trees/${id}/export`)
    for (; job.state === 'running'; job = await get<ExportJob>(one, `/trees/${id}/export`)) await wait(10)
    if (job.state !== 'ready') throw new Error(JSON.stringify(job))
    const file = Buffer.from(await (await one.request('GET', `/api/trees/${id}/export/${job.id}`)).arrayBuffer())
    if (format !== 'gdz') return file.toString('utf8')
    const path = join(server.dataDir, 'essai.gdz')
    writeFileSync(path, file)
    return `${file.toString('latin1')}\n${Buffer.from((await readArchive(path)).gedcom).toString('utf8')}`
  }

  it.each(['gdz', 'ged7', 'ged551'])('le fichier %s ne contient que la branche', async (format) => {
    for (const place of ['Vieuxbourg', 'Cachebourg']) await owner.request('PUT', `/api/trees/${id}/places`, { place, position: [49, 1] })
    for (const name of ['Paul', 'Basile']) await owner.request('PUT', `/api/trees/${id}/people/${who[name]}/exemptions/job`)
    expect(await exportAs(owner, format)).toMatch(OUTSIDE)
    const text = await exportAs(guest, format)
    expect(OUTSIDE.exec(text)).toBeNull()
    expect(text.match(/0 @[^@]+@ INDI/g)).toHaveLength(6)
    expect(text.match(/0 @[^@]+@ FAM\b/g)).toHaveLength(3)
    for (const kept of ['Paul /Témoin/', 'Registre de Vieuxbourg']) expect(text).toContain(kept)
    // Aucun lien vers une fiche absente, qui dirait qu'il manque quelqu'un.
    const known = new Set([...text.matchAll(/^0 (@[^@]+@) /gm)].map(([, xref]) => xref))
    expect([...text.matchAll(/^[1-9]\d* \w+ (@[^@]+@)$/gm)].map(([, xref]) => xref).filter((xref) => !known.has(xref))).toEqual([])
    expect(await get<Download[]>(owner, `/trees/${id}/downloads`)).toMatchObject([{ isBranch: true }])
  })

  it('une partie de la branche ne déborde pas, même demandée depuis quelqu’un du dehors', async () => {
    const text = await exportAs(guest, 'ged7', { kind: 'descendants', personId: who.Paul })
    expect(text.match(/0 @[^@]+@ INDI/g)).toHaveLength(5)
    expect(text).not.toMatch(OUTSIDE)
    await expect(exportAs(guest, 'ged7', { kind: 'descendants', personId: who.Basile })).rejects.toThrow('plus dans l’arbre')
  })

  it('un fichier déjà prêt se ferme quand la branche change', async () => {
    await exportAs(guest, 'ged7')
    expect(await get(guest, `/trees/${id}/export`)).not.toBeNull()
    expect(await change({ branch: { kind: 'ancestors', personId: who.Jean } })).toBe(200)
    expect(await get(guest, `/trees/${id}/export`)).toBeNull()
  })

  it('les PDF ne nomment personne d’autre', async () => {
    const print = (one: Browser, subject: object) => one.request('POST', `/api/trees/${id}/print`, { subject, paper: 'a4', theme: 'sober', textSize: 'normal', contents: ['dates', 'places', 'jobs', 'photos', 'sosa', 'notes', 'sources'] })
    const read = async (response: Response) => {
      if (response.status !== 200) throw new Error(`${response.status} ${await response.text()}`)
      return (await readPdf(new Uint8Array(await response.arrayBuffer()))).text
    }
    const paul = { kind: 'person', personId: who.Paul }
    expect(await read(await print(owner, paul))).toMatch(OUTSIDE)
    const text = await read(await print(guest, paul))
    expect(text).toContain('Paul Témoin')
    expect(text).not.toMatch(OUTSIDE)
    const list = await read(await print(guest, { kind: 'ancestors', personId: who.Luc }))
    expect(list).toContain('Gaspard Modèle')
    expect(list).not.toMatch(OUTSIDE)
    for (const personId of [who.Basile, who.Octave]) expect((await print(guest, { kind: 'person', personId })).status).toBe(400)
  })
})

describe('réglage du propriétaire', () => {
  it('une branche suit les personnes vivantes : masquées, elles gardent leur place', async () => {
    expect(await change({ branch: { kind: 'both', personId: who.Luc }, seesLiving: false })).toBe(200)
    expect(await namesOf(guest)).toEqual(['Paul', 'Anne', 'Jean', 'Rose', 'Gaspard', 'Luc', HIDDEN_NAME])
    const text = await (await guest.request('GET', `/api/trees/${id}/compact`)).text()
    expect(text).not.toMatch(OUTSIDE)
    expect(await get(guest, `/trees/${id}/people/${who.Nina}`)).toMatchObject({ names: [{ text: HIDDEN_NAME }] })
    expect(await change({ seesLiving: true })).toBe(200)
    expect(await namesOf(guest)).toContain('Nina')
  })

  it('agit aussitôt : autre branche, arbre entier, puis de nouveau une branche', async () => {
    expect(await change({ branch: { kind: 'descendants', personId: who.Jean } })).toBe(200)
    expect(await namesOf(guest)).toEqual(['Jean', 'Rose', 'Luc', 'Zélie', 'Octave', 'Nina'])
    expect((await get<GlobalSearchResults>(guest, '/search?q=paul')).total).toBe(0)
    expect(await change({ branch: null })).toBe(200)
    expect(await namesOf(guest)).toEqual(await namesOf(owner))
    expect((await get<GlobalSearchResults>(guest, '/search?q=paul')).total).toBe(1)
    expect((await invite()).status).toBe(201)
    expect(await namesOf(guest)).toHaveLength(6)
    expect((await sharesOf())[0]!.branch).toEqual({ kind: 'ancestors', personId: who.Luc })
  })

  it('une branche se partage en lecture seulement, à partir de quelqu’un de l’arbre', async () => {
    for (const role of ['editor', 'contributor']) {
      expect((await invite({ role })).status).toBe(400)
      expect(await change({ role })).toBe(400)
    }
    for (const branch of [{ kind: 'ancestors', personId: 999_999 }, { kind: 'all' }, { kind: 'both' }, 'both', 3]) {
      expect((await invite({ branch })).status).toBe(400)
      expect(await change({ branch })).toBe(400)
    }
    expect(await sharesOf()).toMatchObject([{ role: 'reader', branch: { kind: 'ancestors', personId: who.Luc } }])
    expect(await change({ role: 'editor', branch: null })).toBe(200)
    expect(await change({ branch: { kind: 'both', personId: who.Luc } })).toBe(400)
    // Même si la base disait autre chose, une branche n'ouvre que la lecture.
    server.db.$client.prepare(`UPDATE shares SET branch_kind = 'both', branch_person_id = ?`).run(who.Luc)
    const scope = openTree(server.db, (await sharesOf())[0]!.userId, id)!
    expect([canModify(scope), canPropose(scope), seesActs(scope)]).toEqual([false, false, false])
  })

  it('une invitation faite sans branche ouvre l’arbre entier, comme avant', async () => {
    expect((await invite({ branch: undefined })).status).toBe(201)
    expect((await sharesOf())[0]!.branch).toBeNull()
    expect((await get<TreeSummary>(guest, `/trees/${id}`)).access).toEqual({ role: 'reader', seesLiving: true, canDownload: true })
    expect(await treeOf(guest)).toEqual(await treeOf(owner))
    expect(await statusOf(guest, 'GET', `/trees/${id}/acts`)).toBe(200)
  })

  it('la personne de départ supprimée, il ne reste rien : jamais l’arbre entier', async () => {
    const { version } = await get<TreeSummary>(owner, `/trees/${id}`)
    expect(await change({ branch: { kind: 'both', personId: who.Gaspard } })).toBe(200)
    expect(await statusOf(owner, 'POST', `/trees/${id}/relatives`, { version, edit: { kind: 'delete', personId: who.Gaspard } })).toBe(200)
    const { people, families } = await treeOf(guest)
    expect([people, families]).toEqual([[], []])
    expect(await get<TreeSummary>(guest, `/trees/${id}`)).toMatchObject({ root: null, import: { individuals: 0, families: 0, sources: 0, media: 0 } })
    expect((await get<GlobalSearchResults>(guest, '/search?q=temoin')).total).toBe(0)
    expect(await statusOf(guest, 'GET', `/trees/${id}/people/${who.Paul}`)).toBe(404)
  })

  it('suit une fusion de la personne de départ, et son annulation', async () => {
    expect(await change({ branch: { kind: 'ancestors', personId: who.Basile } })).toBe(200)
    const { version } = await get<TreeSummary>(owner, `/trees/${id}`)
    const { rows } = await get<{ rows: { key: string }[] }>(owner, `/trees/${id}/merges/${who.Jean}/${who.Basile}`)
    const response = await owner.request('POST', `/api/trees/${id}/merges`, { version, keptId: who.Jean, otherId: who.Basile, choices: Object.fromEntries(rows.map(({ key }) => [key, 'kept'])) })
    expect([response.status, response.status === 200 ? '' : await response.text()]).toEqual([200, ''])
    const { changeId } = (await response.json()) as { changeId: number }
    expect((await sharesOf())[0]!.branch).toEqual({ kind: 'ancestors', personId: who.Jean })
    expect(await namesOf(guest)).toEqual(['Paul', 'Anne', 'Jean'])
    expect(await statusOf(owner, 'POST', `/trees/${id}/changes/${changeId}/undo`)).toBe(200)
    expect((await sharesOf())[0]!.branch).toEqual({ kind: 'ancestors', personId: who.Basile })
    expect(await namesOf(guest)).toEqual(['Paul', 'Anne', 'Basile'])
  })
})
