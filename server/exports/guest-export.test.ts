import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompactTree } from '../../core/tree/compact.ts'
import { blankCase } from '../../core/research/cases.ts'
import { parseGedcom } from '../../core/gedcom/parse.ts'
import { blankReading } from '../../core/research/journal.ts'
import { HIDDEN_NAME } from '../../core/text/names.ts'
import type { PersonDetails } from '../../core/tree/person-details.ts'
import type { Download, Share, ShareInput } from '../../core/sharing/sharing.ts'
import type { ExportJob, TreeSummary } from '../../core/tree/trees.ts'
import { tinyJpeg, tinyPng } from '../../tests/support/family.ts'
import { toLines } from '../../tests/support/gedcom.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingFamily, REVEALING } from '../../tests/support/living.ts'
import { photoForm, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { buildZip } from '../../tests/support/zip.ts'
import { readArchive } from '../gedcom/archive.ts'

const profile = { sub: 'google-cousine', email: 'cousine@example.com' }

let server: TestServer
let owner: Browser
beforeEach(async () => {
  server = await startTestServer({ access })
  owner = new Browser(server)
  await owner.signIn(ownerProfile)
})
afterEach(() => {
  vi.unstubAllGlobals()
  server.close()
})

const get = async <T>(one: Browser, path: string) => (await (await one.request('GET', `/api${path}`)).json()) as T
const statusOf = async (one: Browser, method: string, path: string, body?: unknown) => (await one.request(method, `/api${path}`, body)).status

/**
 * La famille de living.ts, avec en plus ce qu'un vrai fichier contient et que l'application ne montre pas : l'auteur du
 * fichier, des coordonnées, des lignes d'un autre logiciel. Léa a un identifiant qui la nomme.
 */
const content = livingFamily
  .replaceAll('@I3@', '@LEA@')
  .replace('1 SOUR ARBRE_FICTIF', '1 SOUR ARBRE_FICTIF\n1 SUBM @U1@\n1 NOTE Arbre fait par SECRET')
  .replace('1 OCCU menuisier', '1 OCCU menuisier\n1 _AUTRE SECRET\n1 ADDR 1 rue des Lilas\n1 EMAIL secret@example.com\n1 SUBM @U1@\n1 ALIA @LEA@')
  .replace('0 @S1@ SOUR\n1 TITL Registre de Vieuxbourg', '0 @S1@ SOUR\n1 TITL Registre de Vieuxbourg\n1 REPO @R1@')
  .replace('0 TRLR', '0 @R1@ REPO\n1 NAME Archives fictives\n1 PHON SECRET\n0 @R2@ REPO\n1 NAME Archives SECRET\n0 @U1@ SUBM\n1 NAME SECRET\n0 @Z1@ _RECHERCHE SECRET\n0 TRLR')
const images = ['o1.png', 'o2.png', 'Paul et Lea Témoin.png', 'o4.png', 'o5.png', 'o6.png', 'o7.png']
const archive = buildZip([{ name: 'gedcom.ged', content }, ...images.map((name) => ({ name, content: tinyPng }))])

async function importAs(one: Browser, file: Uint8Array, name = 'Arbre fictif'): Promise<number> {
  const { id } = (await (await one.request('POST', '/api/trees', { name, color: 'teal' })).json()) as TreeSummary
  const response = await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=a.gdz`, {
    method: 'POST',
    headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: one.cookie, 'content-type': 'application/octet-stream' },
    body: Buffer.from(file),
  })
  expect(response.status).toBe(202)
  await vi.waitFor(async () => expect((await get<TreeSummary>(one, `/trees/${id}`)).job).toBeNull(), { timeout: 5000 })
  return id
}
async function invite(id: number, input: Partial<ShareInput> = {}): Promise<{ guest: Browser; userId: string }> {
  await owner.request('POST', `/api/trees/${id}/shares`, { email: profile.email, role: 'reader', seesLiving: true, canDownload: true, ...input })
  const guest = new Browser(server)
  await guest.signIn(profile)
  return { guest, userId: (await get<Share[]>(owner, `/trees/${id}/shares`))[0]!.userId }
}
const change = (id: number, userId: string, input: Partial<ShareInput>) => statusOf(owner, 'PATCH', `/trees/${id}/shares/${userId}`, input)

async function prepare(one: Browser, id: number, format = 'gdz', branch: unknown = { kind: 'all' }): Promise<ExportJob> {
  expect(await statusOf(one, 'POST', `/trees/${id}/export`, { format, branch })).toBe(202)
  for (;;) {
    const job = await get<ExportJob>(one, `/trees/${id}/export`)
    if (job.state !== 'running') return job
    await wait(10)
  }
}
const fetchFile = (one: Browser, id: number, job: ExportJob) => one.request('GET', `/api/trees/${id}/export/${job.id}`)
async function download(one: Browser, id: number, format?: string, branch?: unknown): Promise<Uint8Array> {
  const job = await prepare(one, id, format, branch)
  if (job.state !== 'ready') throw new Error(JSON.stringify(job))
  const response = await fetchFile(one, id, job)
  expect(response.status).toBe(200)
  return new Uint8Array(await response.arrayBuffer())
}
/** Tout ce qui se lit dans un fichier. Dans un GDZ, `gedcom.ged` est compressé ; les noms des images et leur contenu ne le sont pas. */
async function readableIn(file: Uint8Array, format: string): Promise<string> {
  const raw = Buffer.from(file).toString('utf8')
  return format === 'gdz' ? `${raw}\n${Buffer.from((await openArchive(file)).gedcom).toString('utf8')}` : raw
}
async function openArchive(file: Uint8Array) {
  const path = join(server.dataDir, 'essai.gdz')
  writeFileSync(path, file)
  return readArchive(path)
}
const linesOf = (file: Uint8Array) => toLines(parseGedcom(file).records)
/** Identifiants des personnes, dans l'ordre du fichier. */
const peopleOf = (id: number) =>
  (server.db.$client.prepare("SELECT id FROM records WHERE tree_id = ? AND kind = 'INDI' ORDER BY position").all(id) as { id: number }[]).map((row) => row.id)
/** Un arbre tel que l'écran le reçoit, sans les identifiants internes, qui changent d'un arbre à l'autre. */
const shapeOf = ({ people, families }: CompactTree) => {
  const rank = new Map(people.map(({ id }, at) => [id, at]))
  return {
    people: people.map(({ given, surname, life, job, isHidden }) => [isHidden ? HIDDEN_NAME : `${given} ${surname}`.trim(), life, job]),
    families: families.map(({ partners, children, married }) => [partners.map((id) => rank.get(id)), children.map((id) => rank.get(id)), married]),
  }
}

describe('un invité télécharge l’arbre, personnes vivantes masquées', () => {
  it.each(['gdz', 'ged7', 'ged551'])('en %s, rien dans le fichier ne parle d’elles, ni de l’auteur', async (format) => {
    const id = await importAs(owner, archive)
    const [paul, , lea] = peopleOf(id)
    await owner.request('PATCH', `/api/trees/${id}`, { rootId: lea })
    for (const one of [paul, lea]) await owner.request('PUT', `/api/trees/${id}/people/${one}/exemptions/job`)
    for (const place of ['Vieuxbourg', 'Cachebourg']) expect(await statusOf(owner, 'PUT', `/trees/${id}/places`, { place, position: [49, 1] })).toBe(204)
    const reading = { ...blankReading('2026-12-01'), kinds: ['birth'], place: 'Vieuxbourg', register: 'CARNET-PRIVE', note: 'CARNET-PRIVE', personIds: [paul] }
    expect(await statusOf(owner, 'POST', `/trees/${id}/readings`, reading)).toBe(201)
    const dossier = { ...blankCase(), question: 'CARNET-PRIVE', note: 'CARNET-PRIVE', personIds: [paul], clues: [{ id: 1, text: 'CARNET-PRIVE', reference: '', link: '', actId: null, weights: [] }] }
    expect(await statusOf(owner, 'POST', `/trees/${id}/cases`, dossier)).toBe(201)
    // Le même contrôle trouve bien ces mots dans le fichier du propriétaire.
    expect(await readableIn(await download(owner, id, format), format)).toMatch(REVEALING)

    const { guest } = await invite(id, { seesLiving: false })
    const text = await readableIn(await download(guest, id, format), format)
    expect(REVEALING.exec(text)).toBeNull()
    for (const kept of ['Paul /Témoin/', 'Archives fictives', 'Vieuxbourg']) expect(text).toContain(kept)
    expect(text.match(new RegExp(HIDDEN_NAME, 'g'))).toHaveLength(3)
    // Le journal de recherche et les dossiers d'énigme restent dans l'application.
    expect(text).not.toContain('CARNET-PRIVE')
    expect(text).not.toMatch(/@U1@|_AUTRE|_RECHERCHE|EMAIL|@LEA@/)
  })

  it('le fichier relu donne l’arbre que l’invité avait à l’écran', async () => {
    const id = await importAs(owner, archive)
    const { guest } = await invite(id, { seesLiving: false })
    const shown = await get<CompactTree>(guest, `/trees/${id}/compact`)
    const again = await importAs(owner, await download(guest, id), 'Relu')
    const read = await get<CompactTree>(owner, `/trees/${again}/compact`)
    const expected = shapeOf(shown)
    // Relue par un propriétaire, une fiche anonyme est une personne qui s'appelle ainsi.
    expect(shapeOf(read)).toEqual(expected)
    expect([...read.places!].sort()).toEqual([...shown.places!].sort())
    expect(expected.people.map(([name]) => name)).toEqual(['Paul Témoin', 'Anne Fictif', HIDDEN_NAME, HIDDEN_NAME, HIDDEN_NAME])
    // Les deux images des défunts, et aucune autre.
    expect((await get<TreeSummary>(owner, `/trees/${again}`)).import).toMatchObject({ media: 2, sources: 2, families: 2 })
  })

  it('une adoption d’une personne vivante ne se devine pas dans le fichier', async () => {
    const adopted = livingFamily.replace('0 TRLR', [
      '0 @I6@ INDI', '1 NAME Rose /Modèle/', '1 BIRT', '2 DATE 1890', '1 DEAT', '2 DATE 1970', '0 @F3@ FAM', '1 WIFE @I6@', '1 CHIL @I3@', '0 TRLR',
    ].join('\n')).replace('1 SEX F\n1 NAME Pupuce', '1 SEX F\n1 FAMC @F1@\n2 PEDI BIRTH\n1 FAMC @F3@\n2 PEDI ADOPTED\n1 NAME Pupuce')
    const id = await importAs(owner, new Uint8Array(Buffer.from(adopted)))
    const { guest } = await invite(id, { seesLiving: false })
    const again = await importAs(owner, await download(guest, id, 'ged7'), 'Relu')
    const shape = shapeOf(await get<CompactTree>(owner, `/trees/${again}/compact`))
    expect(shape).toEqual(shapeOf(await get<CompactTree>(guest, `/trees/${id}/compact`)))
    expect(shape.families).toContainEqual([[5], [], undefined])
  })

  it('une branche part de l’arbre masqué', async () => {
    const id = await importAs(owner, archive)
    const { guest } = await invite(id, { seesLiving: false })
    const file = await download(guest, id, 'ged7', { kind: 'ancestors', personId: peopleOf(id)[2] })
    expect(linesOf(file).filter((line) => line.startsWith('1 NAME') && !line.includes('Archives')).map((line) => line.slice(7))).toEqual(['Paul /Témoin/', 'Anne /Fictif/', HIDDEN_NAME])
    expect(Buffer.from(file).toString()).not.toMatch(REVEALING)
  })
})

describe('un invité qui voit les personnes vivantes', () => {
  it('reçoit le même arbre et les mêmes images, sans ce que l’application ne montre pas', async () => {
    const id = await importAs(owner, archive)
    const { guest } = await invite(id)
    const file = await download(guest, id)
    const again = await importAs(owner, file, 'Relu')
    expect(shapeOf(await get<CompactTree>(owner, `/trees/${again}/compact`))).toEqual(shapeOf(await get<CompactTree>(owner, `/trees/${id}/compact`)))
    expect((await get<TreeSummary>(owner, `/trees/${again}`)).import).toMatchObject({ media: 7, sources: 3 })
    const text = Buffer.from(await download(guest, id, 'ged7')).toString('utf8')
    expect(text).toContain('Léa /Témoin/')
    expect(text).toContain('@LEA@')
    expect(text).not.toMatch(/SUBM|_AUTRE|_RECHERCHE|EMAIL|Arbre fait par/)
    // Le propriétaire garde tout.
    expect(Buffer.from(await download(owner, id, 'ged7')).toString('utf8')).toMatch(/SUBM[\s\S]*_AUTRE[\s\S]*_RECHERCHE/)
  })
})

describe('l’accès au fichier', () => {
  it('se ferme aussitôt que le propriétaire coupe le téléchargement, change l’affichage ou retire l’accès', async () => {
    const id = await importAs(owner, archive)
    const { guest, userId } = await invite(id)
    const whole = await prepare(guest, id)
    // Les personnes vivantes sont masquées après coup : le fichier déjà prêt ne sort plus.
    expect(await change(id, userId, { seesLiving: false })).toBe(200)
    expect((await fetchFile(guest, id, whole)).status).toBe(404)
    expect(await get(guest, `/trees/${id}/export`)).toBeNull()

    const masked = await prepare(guest, id)
    expect(await change(id, userId, { canDownload: false })).toBe(200)
    expect((await fetchFile(guest, id, masked)).status).toBe(403)
    expect(await statusOf(guest, 'POST', `/trees/${id}/export`, { format: 'ged7', branch: { kind: 'all' } })).toBe(403)
    expect(await change(id, userId, { canDownload: true })).toBe(200)
    expect((await fetchFile(guest, id, masked)).status).toBe(200)
    await owner.request('DELETE', `/api/trees/${id}/shares/${userId}`)
    expect((await fetchFile(guest, id, masked)).status).toBe(401)
  })

  it('le fichier du propriétaire et celui de l’invité ne se mélangent pas', async () => {
    const id = await importAs(owner, archive)
    const { guest } = await invite(id, { seesLiving: false })
    const [own, theirs] = [await prepare(owner, id, 'ged7'), await prepare(guest, id, 'ged7')]
    expect(own.id).not.toBe(theirs.id)
    expect((await fetchFile(guest, id, own)).status).toBe(404)
    expect((await fetchFile(owner, id, theirs)).status).toBe(404)
    expect(await (await fetchFile(owner, id, own)).text()).toMatch(REVEALING)
    expect(await (await fetchFile(guest, id, theirs)).text()).not.toMatch(REVEALING)
  })
})

describe('journal des téléchargements', () => {
  const journal = (id: number) => get<Download[]>(owner, `/trees/${id}/downloads`)

  it('dit qui a pris quel fichier et quand, une fois par fichier, sans noter le propriétaire', async () => {
    const id = await importAs(owner, archive)
    const { guest, userId } = await invite(id, { seesLiving: false })
    const start = Date.now()
    const job = await prepare(guest, id, 'ged7', { kind: 'descendants', personId: peopleOf(id)[0] })
    expect(await journal(id)).toEqual([])
    for (let time = 0; time < 2; time++) await (await fetchFile(guest, id, job)).arrayBuffer()
    await download(owner, id)
    const [line, ...others] = await journal(id)
    expect(others).toEqual([])
    expect(line).toEqual({ id: expect.any(Number), email: profile.email, format: 'ged7', isBranch: true, seesLiving: false, at: expect.any(Number) })
    expect(line!.at).toBeGreaterThanOrEqual(start)
    expect(await statusOf(guest, 'GET', `/trees/${id}/downloads`)).toBe(403)

    // L'invité parti, la ligne reste, sans son adresse.
    await owner.request('DELETE', `/api/trees/${id}/shares/${userId}`)
    expect((await journal(id)).map(({ email }) => email)).toEqual([null])
    expect(JSON.stringify(server.db.$client.prepare('SELECT * FROM users').all())).not.toContain('cousine')
    expect(await statusOf(owner, 'DELETE', `/trees/${id}`)).toBe(204)
    expect(server.db.$client.prepare('SELECT * FROM downloads').all()).toEqual([])
  })
})

it('le GDZ d’un invité ne contient que les images et les portraits que ses fiches montrent', async () => {
  const id = await importAs(owner, archive)
  const [paul, , lea] = peopleOf(id)
  const send = async (path: string, fields: Record<string, string | Uint8Array>) => {
    const response = await server.app.request(`${access.publicUrl}/api/trees/${id}/people/${path}`, {
      method: 'POST', headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: owner.cookie }, body: photoForm(fields),
    })
    expect(response.status).toBe(200)
  }
  const detailsOf = (person: number) => get<PersonDetails>(owner, `/trees/${id}/people/${person}`)
  const portrait = async (person: number, caption: string) => {
    await send(`${person}/photos`, { photo: tinyJpeg(caption), caption })
    const { about, editable } = await detailsOf(person)
    const photo = about.media.find(({ title }) => title === caption)!
    await send(`${person}/portrait`, { photo: tinyJpeg(`portrait ${caption}`), revision: editable![0]!.revision, recordId: String(photo.recordId), left: '0', top: '0', size: '100' })
  }
  await portrait(paul!, 'Au jardin')
  await portrait(lea!, 'À la plage')
  const { guest } = await invite(id, { seesLiving: false })
  const filesIn = async (file: Uint8Array) => (await openArchive(file)).files.length
  // Deux images importées, une photo et un portrait, tous de Paul.
  expect(await filesIn(await download(guest, id))).toBe(4)
  expect(await filesIn(await download(owner, id))).toBe(11)

  // La légende nomme une personne vivante : la photo et le portrait qui en vient disparaissent.
  const { about, editable } = await detailsOf(paul!)
  const { recordId } = about.media.find(({ title }) => title === 'Au jardin')!
  expect(await statusOf(owner, 'POST', `/trees/${id}/people/${paul}/photo-edits`, { revision: editable![0]!.revision, edit: { kind: 'caption', recordId, caption: 'Avec Léa Témoin' } })).toBe(200)
  const again = await download(guest, id)
  expect(await filesIn(again)).toBe(2)
  expect(await readableIn(again, 'gdz')).not.toMatch(REVEALING)
})
