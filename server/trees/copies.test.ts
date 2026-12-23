import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import type { CopyKind, CopyPreview, SamePair } from '../../core/merge/copy-people.ts'
import type { TreeLinks } from '../../core/merge/same-person.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { file, person, tinyJpeg, tinyPng } from '../../tests/support/family.ts'
import { gedcom } from '../../tests/support/gedcom.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { dumpTree, hashFiles, snapshot, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { buildZip } from '../../tests/support/zip.ts'

/** Jean, ses parents, sa femme Rose et leur fille Zoé. Son acte de naissance a une image, et une autre a disparu. */
const lines = [
  ...person('I1', 'Pierre /Témoin/', '1770'), '1 SEX M', '1 DEAT Y', ...person('I2', 'Anne /Fictif/', '1775'), '1 SEX F', '1 DEAT Y',
  ...person('I3', 'Jean /Témoin/', '12 MAR 1802'), '2 SOUR @S1@', '1 SEX M', '1 _LU oui', '1 DEAT Y', ...person('I4', 'Rose /Modèle/', '1805'), '1 SEX F', '1 DEAT Y',
  ...person('I5', 'Zoé /Témoin/', '1830'), '1 SEX F', '1 DEAT Y', '1 SOUR @S1@', ...person('I6', 'Paul /Ailleurs/', '1700'), '1 DEAT Y', '1 SOUR @S1@',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I4@', '1 CHIL @I5@', '1 MARR', '2 DATE 1829',
  '0 @S1@ SOUR', '1 TITL Registre fictif', '1 REPO @R1@', '1 OBJE @O1@', '1 OBJE @O2@', '0 @R1@ REPO', '1 NAME Archives fictives',
  '0 @O1@ OBJE', '1 FILE images/acte.png', '2 FORM image/png', '0 @O2@ OBJE', '1 FILE images/perdue.png', '2 FORM image/png',
]
const archive = () => buildZip([{ name: 'gedcom.ged', content: gedcom('7.0', ...lines) }, { name: 'images/acte.png', content: tinyPng }])
const ids = async (server: TestServer, id: number) => Object.fromEntries((await server.compact(id)).people.map((one) => [one.given, one.id])) as Record<string, number>

describe('copier vers un autre arbre', () => {
  let server: TestServer
  let a: number, b: number
  let inA: Record<string, number>
  beforeEach(async () => {
    server = await startTestServer()
    ;[a, b] = [await server.createTree('Départ'), await server.createTree('Arrivée')]
    await server.importFile(a, archive(), 'depart.gdz')
    inA = await ids(server, a)
  })
  afterEach(() => server.close())

  const request = async (path: string, kind: CopyKind, name: string, same: SamePair[] = [], more: object = {}) =>
    server.call('POST', `/trees/${a}/copies${path}`, { otherTreeId: b, choice: { kind, personId: inA[name] }, same, version: (await server.tree(a)).version, otherVersion: (await server.tree(b)).version, ...more })
  const preview = async (kind: CopyKind, name: string, same?: SamePair[]) => (await request('/preview', kind, name, same)).body as CopyPreview
  const copy = async (kind: CopyKind, name: string, same?: SamePair[]) => {
    const { status, body } = await request('', kind, name, same)
    expect([status, body.error]).toEqual([200, undefined])
    return body as { changeId: number; personId: number; tree: TreeSummary }
  }
  const links = async (id: number) => ((await server.call('GET', `/trees/${id}/links`)).body as TreeLinks).same.map(({ personId, other }) => [personId, other.id])
  /** Tout l'arbre, sauf les liens entre arbres : une copie en pose des deux côtés. */
  const content = (id: number) => {
    const { rows, files } = snapshot(server, id)
    return { files, rows: { ...rows, person_links: [] } }
  }

  it('montre ce qui sera copié, sans rien écrire', async () => {
    const before = [snapshot(server, a), snapshot(server, b)]
    expect(await preview('ancestors', 'Jean')).toEqual({
      counts: { people: 3, families: 1, sources: 1, media: 2, others: 1, reused: 0 }, present: 0, apart: [], size: tinyPng.length, missing: 1, unsupported: 0,
    })
    expect([snapshot(server, a), snapshot(server, b)]).toEqual(before)
  })

  it('copie une branche avec ses sources et ses images dans un arbre encore vide, sans changer celui de départ', async () => {
    const before = content(a)
    const { personId, tree } = await copy('ancestors', 'Jean')
    expect(content(a)).toEqual(before)
    expect([tree.id, tree.root?.name, (await server.compact(b)).people.map(({ given }) => given)]).toEqual([b, 'Jean Témoin', ['Pierre', 'Anne', 'Jean']])
    const jean = await server.details(b, personId)
    expect(JSON.stringify(jean)).toContain('Registre fictif')
    expect(server.db.$client.prepare(`SELECT count(*) AS n FROM records WHERE tree_id = ? AND instr(structure, '"_LU"') > 0`).get(b)).toEqual({ n: 1 })
    const images = (await server.act(b, (await server.acts(b)).acts[0]!.id)).media
    expect(images.map(({ state }) => state)).toEqual(['stored', 'missing'])
    const response = await server.app.request(`/api/trees/${b}/media/${images[0]!.recordId}/0`)
    expect(Buffer.from(await response.arrayBuffer()).equals(tinyPng)).toBe(true)
    expect(Object.keys(hashFiles(join(server.dataDir, 'trees', String(b), 'photos')))).toHaveLength(1)
    // Chaque copie est reliée à sa fiche de départ.
    expect(await links(b)).toHaveLength(3)
    expect(await links(a)).toContainEqual([inA.Jean, personId])
  })

  it('une seconde copie ne recopie ni les personnes ni les sources déjà là, et s’y rattache', async () => {
    const first = await copy('ancestors', 'Jean')
    expect(await preview('both', 'Jean')).toMatchObject({ counts: { people: 2, families: 1, sources: 0, media: 0, others: 0, reused: 1 }, present: 3 })
    await copy('both', 'Jean')
    const tree = await server.compact(b)
    expect(tree.people.map(({ given }) => given).sort()).toEqual(['Anne', 'Jean', 'Pierre', 'Rose', 'Zoé'])
    expect(tree.families.map(({ partners, children }) => [partners.length, children.length])).toEqual([[2, 1], [2, 1]])
    expect(tree.families[1]!.partners).toContain(first.personId)
    expect((await server.acts(b)).acts).toHaveLength(1)
    const { status, body } = await request('', 'both', 'Jean')
    expect([status, body.error]).toEqual([400, expect.stringContaining('rien à copier')])
  })

  it('une personne reconnue garde sa fiche et reçoit ses proches, puis tout s’annule et se rétablit', async () => {
    await server.importFile(b, file(...person('I1', 'Jean /Témoin/', '1802'), '1 OCCU maire', ...person('I2', 'Marcel /Autre/', '1900')))
    const inB = await ids(server, b)
    const before = content(b)
    const same = [{ personId: inA.Jean!, otherId: inB.Jean! }]
    expect(await preview('both', 'Jean', same)).toMatchObject({ counts: { people: 4, families: 2 }, present: 1 })
    const { changeId, personId } = await copy('both', 'Jean', same)
    expect(personId).toBe(inB.Jean)
    const jean = JSON.stringify(await server.details(b, personId))
    expect([jean.includes('maire'), jean.includes('12 MAR')]).toEqual([true, false])
    expect(await links(b)).toHaveLength(5)
    const after = await server.compact(b)

    const [change] = (await server.history(b)).changes
    expect(change).toMatchObject({ id: changeId, records: [], state: 'undoable', copy: { from: 'Départ', counts: { people: 4 } } })
    expect((await server.undo(b, changeId)).status).toBe(200)
    const { rows, files } = content(b)
    for (const table of ['records', 'individuals', 'names', 'events', 'family_members', 'media_files'] as const) expect(rows[table as keyof typeof rows]).toEqual(before.rows[table as keyof typeof rows])
    expect(await links(b)).toEqual([])
    expect(await links(a)).toEqual([])
    // Les fichiers restent : la copie peut encore être rétablie.
    expect(Object.keys(files)).toHaveLength(Object.keys(before.files).length + 1)

    const [undone] = (await server.history(b)).changes
    expect(undone).toMatchObject({ isUndo: true, state: 'undoable', copy: { isRemoved: true } })
    expect((await server.undo(b, undone!.id)).status).toBe(200)
    expect(await server.compact(b)).toEqual(after)
    expect(await links(b)).toHaveLength(5)
  })

  it('annuler la première copie laisse la source que la seconde utilise', async () => {
    const first = await copy('person', 'Jean')
    const { personId: rootId } = await copy('person', 'Paul')
    await server.call('PATCH', `/trees/${b}`, { rootId })
    expect((await server.undo(b, first.changeId)).status).toBe(200)
    expect((await server.compact(b)).people.map(({ given }) => given)).toEqual(['Paul'])
    const [act] = (await server.acts(b)).acts
    expect((await server.act(b, act!.id)).media).toHaveLength(2)
  })

  it('ne rétablit pas une copie refaite entre-temps', async () => {
    await server.importFile(b, file(...person('I2', 'Marcel /Autre/', '1900')))
    const { changeId } = await copy('person', 'Jean')
    const { status: undone, body } = await server.undo(b, changeId)
    expect(undone).toBe(200)
    await copy('person', 'Jean')
    const { status, body: refusal } = await server.undo(b, body.changeId)
    expect([status, refusal.error]).toEqual([400, expect.stringContaining('de nouveau')])
    expect((await server.compact(b)).people.filter(({ given }) => given === 'Jean')).toHaveLength(1)
  })

  it('emporte les photos et le portrait ajoutés dans l’appli', async () => {
    await server.addPhoto(a, inA.Paul!, 'À la foire', tinyJpeg('foire'))
    const photo = (await server.details(a, inA.Paul!)).about.media[0]!
    await server.choosePortrait(a, inA.Paul!, photo.recordId, tinyJpeg('portrait'))
    const { personId } = await copy('person', 'Paul')
    const paul = await server.details(b, personId)
    const { recordId, ...rest } = photo
    expect(paul.about.media).toEqual([{ ...rest, recordId: expect.any(Number) }])
    expect(paul.about.media[0]!.recordId).not.toBe(recordId)
    const portrait = await server.app.request(`/api/trees/${b}/people/${personId}/portrait`)
    expect(Buffer.from(await portrait.arrayBuffer()).equals(tinyJpeg('portrait'))).toBe(true)
    // Rien ne relie les fichiers des deux arbres.
    await server.call('DELETE', `/trees/${a}`)
    expect((await server.app.request(`/api/trees/${b}/media/${paul.about.media[0]!.recordId}/0`)).status).toBe(200)
  })

  it('la copie survit à un export puis à un réimport de l’arbre', async () => {
    await copy('both', 'Jean')
    const { content: exported } = await server.exportTree(b)
    expect(await server.importFile(b, exported, 'arrivee.gdz')).toMatchObject({ preview: { counts: { added: 0, removed: 0 } } })
    expect(await server.confirm(b)).toBeNull()
    expect((await server.compact(b)).people).toHaveLength(5)
  })

  it('refuse un arbre qui a changé, une fiche reliée deux fois et une demande mal formée', async () => {
    await server.importFile(b, file(...person('I1', 'Jean /Témoin/', '1802'), ...person('I2', 'Marcel /Autre/', '1900')))
    const inB = await ids(server, b)
    const before = [snapshot(server, a), snapshot(server, b)]
    expect((await request('', 'person', 'Jean', [], { otherVersion: '1.0' })).status).toBe(409)
    expect((await request('', 'person', 'Jean', [], { version: '9.9' })).status).toBe(409)
    expect((await request('', 'both', 'Jean', [{ personId: inA.Jean!, otherId: inB.Jean! }, { personId: inA.Pierre!, otherId: inB.Jean! }])).status).toBe(400)
    expect((await request('', 'both', 'Jean', [{ personId: inA.Jean!, otherId: inA.Rose! }])).status).toBe(400)
    expect((await request('', 'person', 'Jean', [], { otherTreeId: a })).status).toBe(400)
    expect((await request('', 'person', 'Jean', [], { choice: { kind: 'all' } })).status).toBe(400)
    expect((await request('', 'person', 'Jean', [], { otherTreeId: 999 })).status).toBe(404)
    expect([snapshot(server, a), snapshot(server, b)]).toEqual(before)
  })

  it('un proche déjà relié à une troisième fiche y relie aussi la copie', async () => {
    const c = await server.createTree('Tiers')
    await server.importFile(c, file(...person('I1', 'Jean /Témoin/', '1802')))
    await server.call('POST', `/trees/${a}/links`, { personId: inA.Jean, otherTreeId: c, otherId: (await ids(server, c)).Jean, state: 'same' })
    await copy('person', 'Jean')
    expect(await links(c)).toHaveLength(2)
  })
})

describe('un invité', () => {
  const profile = { sub: 'google-cousine', email: 'cousine@example.com' }
  let server: TestServer
  let owner: Browser, guest: Browser
  let a: number, b: number
  let inA: Record<string, number>
  const json = async <T>(one: Browser, path: string) => (await (await one.request('GET', `/api${path}`)).json()) as T
  const newTree = async (name: string) => {
    const { id } = (await (await owner.request('POST', '/api/trees', { name, color: 'teal' })).json()) as TreeSummary
    await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=a.ged`, {
      method: 'POST', headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: owner.cookie, 'content-type': 'application/octet-stream' }, body: file(...person('I1', 'Jean /Témoin/', '1802'), ...person('I2', 'Rose /Modèle/', '1805')),
    })
    await vi.waitFor(async () => expect((await json<TreeSummary>(owner, `/trees/${id}`)).import).not.toBeNull(), { timeout: 5000 })
    return id
  }
  const versionOf = async (id: number) => (await json<TreeSummary>(owner, `/trees/${id}`)).version
  const send = async (one: Browser, from: number, otherTreeId: number, path = '') =>
    one.request('POST', `/api/trees/${from}/copies${path}`, { otherTreeId, choice: { kind: 'person', personId: inA.Jean }, same: [], version: await versionOf(from), otherVersion: await versionOf(otherTreeId) })

  beforeEach(async () => {
    server = await startTestServer({ access })
    owner = new Browser(server)
    await owner.signIn(ownerProfile as typeof profile)
    ;[a, b] = [await newTree('Arbre caché'), await newTree('B')]
    const { people } = await json<{ people: { id: number; given: string }[] }>(owner, `/trees/${a}/compact`)
    inA = Object.fromEntries(people.map((one) => [one.given, one.id]))
    guest = new Browser(server)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    server.close()
  })
  const share = (id: number) => owner.request('POST', `/api/trees/${id}/shares`, { email: profile.email, role: 'editor', seesLiving: true })

  it('ne copie rien, même avec les deux arbres en modification', async () => {
    await share(a)
    await share(b)
    await guest.signIn(profile)
    const before = [dumpTree(server.db, a), dumpTree(server.db, b)]
    for (const path of ['', '/preview']) expect((await send(guest, a, b, path)).status).toBe(403)
    expect([dumpTree(server.db, a), dumpTree(server.db, b)]).toEqual(before)
  })

  it('avec le seul arbre d’arrivée, il n’apprend rien de l’autre et n’annule pas la copie', async () => {
    await share(b)
    await guest.signIn(profile)
    const { changeId } = (await (await send(owner, a, b)).json()) as { changeId: number }
    for (const path of ['changes', 'links', 'compact']) {
      const text = await (await guest.request('GET', `/api/trees/${b}/${path}`)).text()
      expect([path, text.includes('Arbre caché')]).toEqual([path, false])
    }
    const { changes } = await json<{ changes: unknown[] }>(guest, `/trees/${b}/changes`)
    expect(changes[0]).toMatchObject({ state: 'locked', copy: { counts: { people: 1 } } })
    expect((await guest.request('POST', `/api/trees/${b}/changes/${changeId}/undo`)).status).toBe(400)
    expect((await send(guest, a, b)).status).toBe(404)
    expect((await owner.request('POST', `/api/trees/${b}/changes/${changeId}/undo`)).status).toBe(200)
  })
})
