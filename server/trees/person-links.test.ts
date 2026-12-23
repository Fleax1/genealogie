import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TreeLinks } from '../../core/merge/same-person.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { file, person } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'

/** Jean, sa fille Rose, née assez tard pour être tenue pour vivante, et Paul, sans lien avec eux. */
const lines = [
  ...person('I1', 'Jean /Témoin/', '1850'), '1 DEAT', '2 DATE 1900', ...person('I2', 'Rose /Témoin/', '2001'), ...person('I3', 'Paul /Secret/', '1840'), '1 DEAT', '2 DATE 1890',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@',
]
/** La même, avec Jean là deux fois. */
const twice = [...lines, ...person('I4', 'Jean /Témoin/', '1850')]

describe('relier deux fiches', () => {
  let server: TestServer
  let a: number, b: number, c: number
  let inA: number[], inB: number[], inC: number[]
  beforeEach(async () => {
    server = await startTestServer()
    ;[a, b, c] = [await server.createTree('A'), await server.createTree('B'), await server.createTree('C')]
    for (const id of [a, b, c]) await server.importFile(id, file(...twice))
    ;[inA, inB, inC] = (await Promise.all([a, b, c].map(async (id) => (await server.compact(id)).people.map((one) => one.id)))) as [number[], number[], number[]]
  })
  afterEach(() => server.close())

  const links = async (id: number) => (await server.call('GET', `/trees/${id}/links`)).body as TreeLinks
  const set = (from: number, personId: number, otherTreeId: number, otherId: number, state: string | null = 'same') => server.call('POST', `/trees/${from}/links`, { personId, otherTreeId, otherId, state })
  const pairs = async (id: number, view: keyof TreeLinks = 'same') => (await links(id))[view].map(({ personId, other }) => [personId, other.treeId, other.id])
  const merge = async (id: number, keptId: number, otherId: number) => {
    const { status, body } = await server.call('POST', `/trees/${id}/merges`, { version: (await server.tree(id)).version, keptId, otherId, choices: { BIRT: 'kept', DEAT: 'kept' } })
    expect(status).toBe(200)
    return body.changeId as number
  }

  it('se voit des deux côtés, avec son auteur, sans rien changer aux fiches', async () => {
    const before = [await server.compact(a), await server.compact(b), await server.tree(a)]
    const { status, body } = await set(a, inA[0]!, b, inB[0]!)
    expect([status, body]).toEqual([200, { same: [{ personId: inA[0], other: { treeId: b, id: inB[0], name: 'Jean Témoin', life: expect.stringContaining('1850') } }], different: [] }])
    expect(await pairs(b)).toEqual([[inB[0], a, inA[0]]])
    expect(await pairs(c)).toEqual([])
    expect([await server.compact(a), await server.compact(b), await server.tree(a)]).toEqual(before)
    expect(server.db.$client.prepare('SELECT DISTINCT author_id, origin, status FROM person_links').all()).toEqual([{ author_id: 'local', origin: 'manual', status: 'official' }])
    // Une seconde fois ne change rien.
    expect((await set(b, inB[0]!, a, inA[0]!)).status).toBe(200)
    expect(await pairs(a)).toHaveLength(1)
  })

  it('relie de proche en proche, et délier détache la fiche de toutes les autres', async () => {
    await set(a, inA[0]!, b, inB[0]!)
    await set(b, inB[0]!, c, inC[0]!)
    expect(await pairs(a)).toEqual([[inA[0], b, inB[0]], [inA[0], c, inC[0]]])
    expect((await set(a, inA[0]!, c, inC[0]!, null)).status).toBe(200)
    expect([await pairs(a), await pairs(b), await pairs(c)]).toEqual([[[inA[0], b, inB[0]]], [[inB[0], a, inA[0]]], []])
    // Annuler la relie de nouveau à toutes.
    await set(a, inA[0]!, c, inC[0]!)
    expect(await pairs(c)).toHaveLength(2)
  })

  it('refuse deux fiches du même arbre pour une même personne, même de proche en proche', async () => {
    await set(a, inA[0]!, b, inB[0]!)
    await set(b, inB[0]!, c, inC[0]!)
    for (const [from, personId, tree, id] of [[a, inA[0], b, inB[3]], [a, inA[3], c, inC[0]]] as const) {
      const { status, body } = await set(from, personId!, tree, id!)
      expect([status, body.error]).toEqual([400, expect.stringMatching(/déjà reliée/)])
    }
    expect(await pairs(a)).toHaveLength(2)
  })

  it('retient un refus, des deux côtés, puis l’oublie', async () => {
    await set(a, inA[0]!, b, inB[0]!, 'different')
    expect([await pairs(a), await pairs(a, 'different'), await pairs(b, 'different')]).toEqual([[], [[inA[0], b, inB[0]]], [[inB[0], a, inA[0]]]])
    await set(a, inA[0]!, b, inB[0]!)
    expect([await pairs(a), await pairs(a, 'different')]).toEqual([[[inA[0], b, inB[0]]], []])
    await set(b, inB[0]!, a, inA[0]!, 'different')
    expect([await pairs(a), await pairs(a, 'different')]).toEqual([[], [[inA[0], b, inB[0]]]])
    await set(a, inA[0]!, b, inB[0]!, null)
    expect(await links(a)).toEqual({ same: [], different: [] })
  })

  it('refuse une demande mal faite, le même arbre, une personne ou un arbre absent', async () => {
    expect((await set(a, inA[0]!, a, inA[3]!)).status).toBe(400)
    expect((await set(a, inA[0]!, b, inB[0]!, 'peut-être')).status).toBe(400)
    expect((await set(a, inA[0]!, 999, inB[0]!)).status).toBe(404)
    // La fiche d'un autre arbre que celui annoncé.
    expect((await set(a, inA[0]!, b, inC[0]!)).status).toBe(404)
    expect(server.db.$client.prepare('SELECT count(*) AS n FROM person_links').get()).toEqual({ n: 0 })
  })

  it('suit une fusion, et la rend à son annulation, dans tous les ordres', async () => {
    await set(a, inA[3]!, b, inB[3]!)
    const [first, second] = [await merge(a, inA[0]!, inA[3]!), await merge(b, inB[0]!, inB[3]!)]
    expect([await pairs(a), await pairs(b)]).toEqual([[[inA[0], b, inB[0]]], [[inB[0], a, inA[0]]]])
    // Celle faite en premier s'annule en premier.
    const undone = await server.undo(a, first)
    expect(await pairs(a)).toEqual([[inA[3], b, inB[0]]])
    await server.undo(b, second)
    expect(await pairs(a)).toEqual([[inA[3], b, inB[3]]])
    // Annuler l'annulation refait la fusion.
    await server.undo(a, undone.body.changeId)
    expect(await pairs(a)).toEqual([[inA[0], b, inB[3]]])
    // Délié après la fusion : l'annuler ne ramène pas le lien.
    await set(a, inA[0]!, b, inB[3]!, null)
    expect(await pairs(b)).toEqual([])
    expect(server.db.$client.prepare('SELECT count(*) AS n FROM person_links').get()).toEqual({ n: 0 })
  })

  it('après une fusion, un lien confirmé l’emporte sur un refus', async () => {
    await set(a, inA[0]!, b, inB[0]!, 'different')
    await set(a, inA[3]!, b, inB[0]!)
    await merge(a, inA[0]!, inA[3]!)
    expect([await pairs(a), await pairs(a, 'different')]).toEqual([[[inA[0], b, inB[0]]], []])
  })

  it('survit à un réimport, disparaît avec la fiche et revient avec elle', async () => {
    await set(a, inA[0]!, b, inB[0]!)
    await server.importFile(a, file(...twice, ...person('I9', 'Luc /Modèle/', '1780')))
    expect(await server.confirm(a)).toBeNull()
    expect(await pairs(b)).toEqual([[inB[0], a, inA[0]]])
    const { body } = await server.relate(b, { kind: 'delete', personId: inB[2]! })
    await set(a, inA[2]!, b, inB[2]!)
    expect(await pairs(a)).toHaveLength(1)
    await server.undo(b, body.changeId)
    await set(a, inA[2]!, b, inB[2]!)
    const gone = await server.relate(b, { kind: 'delete', personId: inB[2]! })
    expect(await pairs(a)).toHaveLength(1)
    await server.undo(b, gone.body.changeId)
    expect(await pairs(a)).toHaveLength(2)
  })

  it('un retour à l’avant-réimport garde le lien, fusion faite entre-temps comprise', async () => {
    await set(a, inA[3]!, b, inB[0]!)
    await server.importFile(a, file(...twice, ...person('I9', 'Luc /Modèle/', '1780')))
    expect(await server.confirm(a)).toBeNull()
    await merge(a, inA[0]!, inA[3]!)
    expect(await pairs(b)).toEqual([[inB[0], a, inA[0]]])
    await server.goBack(a)
    expect(await pairs(b)).toEqual([[inB[0], a, inA[3]]])
  })

  it('supprimer un arbre efface ses liens et laisse ceux des autres', async () => {
    await set(a, inA[0]!, b, inB[0]!)
    await set(b, inB[0]!, c, inC[0]!)
    const before = await server.compact(a)
    await server.call('DELETE', `/trees/${b}`)
    expect(await pairs(a)).toEqual([[inA[0], c, inC[0]]])
    expect(await server.compact(a)).toEqual(before)
    expect(server.db.$client.prepare('SELECT count(*) AS n FROM person_links').get()).toEqual({ n: 2 })
  })

  it('n’entre pas dans un fichier exporté', async () => {
    const text = async () => new TextDecoder().decode((await server.exportTree(a, 'ged7')).content).replace(/^\d (DATE|TIME) .*$/gm, '')
    const before = await text()
    await set(a, inA[0]!, b, inB[0]!)
    expect(await text()).toBe(before)
  })
})

describe('ce que voit un invité', () => {
  const OTHER = 'autre@example.com'
  const profile = { sub: 'google-cousine', email: 'cousine@example.com' }
  let server: TestServer
  let owner: Browser
  let a: number, b: number
  let inA: Record<string, number>, inB: Record<string, number>
  const json = async <T>(one: Browser, path: string) => (await (await one.request('GET', `/api${path}`)).json()) as T
  const newTree = async (one: Browser, name: string) => {
    const { id } = (await (await one.request('POST', '/api/trees', { name, color: 'teal' })).json()) as TreeSummary
    await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=a.ged`, {
      method: 'POST', headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: one.cookie, 'content-type': 'application/octet-stream' }, body: file(...lines),
    })
    await vi.waitFor(async () => expect((await json<TreeSummary>(one, `/trees/${id}`)).import).not.toBeNull(), { timeout: 5000 })
    const { people } = await json<{ people: { id: number; given: string }[] }>(one, `/trees/${id}/compact`)
    return [id, Object.fromEntries(people.map((person) => [person.given, person.id]))] as [number, Record<string, number>]
  }
  const link = (one: Browser, from: number, personId: number, otherTreeId: number, otherId: number, state: string | null = 'same') =>
    one.request('POST', `/api/trees/${from}/links`, { personId, otherTreeId, otherId, state })
  const share = (id: number, more: object = {}) => owner.request('POST', `/api/trees/${id}/shares`, { email: profile.email, role: 'reader', seesLiving: true, ...more })
  const signIn = async (who = profile) => {
    const one = new Browser(server)
    await one.signIn(who)
    return one
  }
  const names = async (one: Browser, id: number) => (await json<TreeLinks>(one, `/trees/${id}/links`)).same.map(({ other }) => other.name)

  beforeEach(async () => {
    server = await startTestServer({ access: { ...access, ownerEmails: [...access.ownerEmails, OTHER] } })
    owner = await signIn(ownerProfile as typeof profile)
    ;[a, inA] = await newTree(owner, 'A')
    ;[b, inB] = await newTree(owner, 'Arbre caché')
    for (const name of ['Jean', 'Rose']) expect((await link(owner, a, inA[name]!, b, inB[name]!)).status).toBe(200)
    await link(owner, a, inA.Paul!, b, inB.Paul!, 'different')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    server.close()
  })

  it('avec un seul des deux arbres, rien ne parle de l’autre', async () => {
    await share(a, { role: 'editor' })
    const guest = await signIn()
    for (const path of ['links', 'compact', 'changes', `people/${inA.Jean}`]) {
      const text = await (await guest.request('GET', `/api/trees/${a}/${path}`)).text()
      expect([path, text.includes('Arbre caché'), text.includes(`"treeId":${b}`)]).toEqual([path, false, false])
    }
    expect(await json(guest, `/trees/${a}/links`)).toEqual({ same: [], different: [] })
    expect((await guest.request('GET', `/api/trees/${b}/links`)).status).toBe(404)
  })

  it('avec les deux, il voit les liens, jamais les refus, et ne les change pas', async () => {
    await share(a, { role: 'editor' })
    await share(b, { role: 'editor' })
    const guest = await signIn()
    expect((await names(guest, a)).sort()).toEqual(['Jean Témoin', 'Rose Témoin'])
    expect((await json<TreeLinks>(guest, `/trees/${a}/links`)).different).toEqual([])
    expect((await json<TreeLinks>(owner, `/trees/${a}/links`)).different).toHaveLength(1)
    const before = dumpTree(server.db, a)
    expect((await link(guest, a, inA.Jean!, b, inB.Jean!, null)).status).toBe(403)
    expect(dumpTree(server.db, a)).toEqual(before)
  })

  it('une personne vivante masquée d’un côté ne se devine pas par l’autre', async () => {
    await share(a)
    await share(b, { seesLiving: false })
    const guest = await signIn()
    expect([await names(guest, a), await names(guest, b)]).toEqual([['Jean Témoin'], ['Jean Témoin']])
  })

  it('une fiche hors de la branche partagée non plus', async () => {
    await share(a)
    await share(b, { branch: { kind: 'ancestors', personId: inB.Paul } })
    const guest = await signIn()
    expect([await names(guest, a), await names(guest, b)]).toEqual([[], []])
  })

  it('un partage retiré ferme aussitôt le lien', async () => {
    await share(a)
    await share(b)
    const guest = await signIn()
    expect(await names(guest, a)).toHaveLength(2)
    const [one] = await json<{ userId: string }[]>(owner, `/trees/${b}/shares`)
    await owner.request('DELETE', `/api/trees/${b}/shares/${one!.userId}`)
    expect(await names(guest, a)).toEqual([])
  })

  it('deux comptes ne relient pas leurs arbres, même partagés', async () => {
    const other = await signIn({ sub: 'google-autre', email: OTHER })
    const [own, people] = await newTree(other, 'Le sien')
    await owner.request('POST', `/api/trees/${a}/shares`, { email: OTHER, role: 'editor', seesLiving: true })
    expect((await link(other, own, people.Jean!, a, inA.Jean!)).status).toBe(404)
    expect((await link(owner, a, inA.Jean!, own, people.Jean!)).status).toBe(404)
    expect(await names(other, own)).toEqual([])
  })
})
