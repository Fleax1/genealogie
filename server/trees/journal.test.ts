import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blankReading, type Journal, type ReadingInput } from '../../core/research/journal.ts'
import { actEntry } from '../../tests/support/acts.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { family, file, person } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
let id: number
let jean: number
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, file(...family, '0 @S1@ SOUR', '1 TITL Registre importé'))
  jean = (await server.people(id, 'jean'))[0]!.id
})
const clients: Client[] = []
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  vi.unstubAllGlobals()
  server.close()
})

const reading = (more: Partial<ReadingInput> = {}): ReadingInput => ({ ...blankReading('2026-12-01'), kinds: ['birth'], place: 'Testigny', from: 1800, to: 1805, ...more })
const url = (readingId?: number, treeId = id) => `/trees/${treeId}/readings${readingId === undefined ? '' : `/${readingId}`}`
const add = async (more: Partial<ReadingInput> = {}) => (await server.call('POST', url(), reading(more))).body as Journal
const read = async (treeId = id) => (await server.call('GET', url(undefined, treeId))).body as Journal

describe('journal de recherche', () => {
  it('garde une lecture, la corrige et la supprime', async () => {
    const [made] = (await add({ personIds: [jean], views: '1 à 45', note: 'Table lue\nen entier' })).readings
    expect(made).toEqual({ ...reading({ personIds: [jean], views: '1 à 45', note: 'Table lue\nen entier' }), id: made!.id })
    const { status, body } = await server.call('PUT', url(made!.id), reading({ result: 'partial', from: null, to: null }))
    expect([status, body]).toEqual([200, { readings: [{ ...reading({ result: 'partial', from: null, to: null }), id: made!.id }], foundAt: [] }])
    expect(await read()).toEqual(body)
    expect((await server.call('DELETE', url(made!.id))).body.readings).toEqual([])
    for (const method of ['PUT', 'DELETE']) expect((await server.call(method, url(made!.id), reading())).status).toBe(404)
  })

  it('range la lecture la plus récente d’abord, avec son auteur et son origine en base', async () => {
    for (const readOn of ['2026-12-01', '2026-12-20', '2026-11-03', '2026-12-20']) await add({ readOn, register: readOn })
    const { readings } = await read()
    expect(readings.map(({ readOn }) => readOn)).toEqual(['2026-12-20', '2026-12-20', '2026-12-01', '2026-11-03'])
    expect(readings[0]!.id).toBeGreaterThan(readings[1]!.id)
    expect(server.db.$client.prepare('SELECT DISTINCT author_id, origin, status FROM readings').all()).toEqual([{ author_id: 'local', origin: 'manual', status: 'official' }])
  })

  it('refuse une lecture incomplète ou mal formée, sans rien écrire', async () => {
    for (const more of [{ kinds: [] }, { place: '' }, { from: 1810, to: 1800 }, { link: 'javascript:alert(1)' }]) {
      const { status, body } = await server.call('POST', url(), reading(more as Partial<ReadingInput>))
      expect([status, body.error]).toEqual([400, expect.stringMatching(/\.$/)])
    }
    for (const body of [{}, { ...reading(), result: 'autre' }, { ...reading(), readOn: 'hier' }]) expect((await server.call('POST', url(), body)).status).toBe(400)
    expect((await read()).readings).toEqual([])
  })

  it('ne se mélange pas avec celui d’un autre arbre', async () => {
    const other = await server.createTree('Autre')
    await server.importFile(other, file(...family))
    const [made] = (await add()).readings
    expect((await read(other)).readings).toEqual([])
    for (const method of ['PUT', 'DELETE']) expect((await server.call(method, url(made!.id, other), reading())).status).toBe(404)
    expect((await server.call('POST', url(undefined, other), reading({ personIds: [jean] }))).status).toBe(400)
    expect((await read()).readings).toHaveLength(1)
  })

  it('garde une personne supprimée depuis, sans en accepter une inconnue', async () => {
    const [made] = (await add({ personIds: [jean] })).readings
    const { body } = await server.relate(id, { kind: 'delete', personId: jean })
    expect((await read()).readings[0]!.personIds).toEqual([jean])
    expect((await server.call('PUT', url(made!.id), reading({ personIds: [jean], note: 'Relu' }))).status).toBe(200)
    expect((await server.call('POST', url(), reading({ personIds: [jean] }))).status).toBe(400)
    expect((await server.undo(id, body.changeId)).status).toBe(200)
    expect((await read()).readings[0]).toMatchObject({ personIds: [jean], note: 'Relu' })
  })

  it('donne la date des actes saisis dans l’appli, pas de ceux du fichier', async () => {
    const before = Date.now()
    expect((await server.saveAct(id, actEntry(jean, { tag: 'BIRT', date: '12 MAR 1802' }))).status).toBe(200)
    const { foundAt } = await read()
    expect(foundAt).toHaveLength(1)
    expect(foundAt[0]).toBeGreaterThanOrEqual(before)
  })
})

describe('après un réimport', () => {
  it('le journal reste, et revenir en arrière ne le change pas', async () => {
    const journal = await add({ personIds: [jean] })
    await server.importFile(id, file(...family.map((line) => line.replace('@I3@', '@P77@'))))
    expect(await server.confirm(id)).toBeNull()
    expect(await read()).toMatchObject({ readings: journal.readings })
    expect((await server.people(id, 'jean'))[0]!.id).toBe(jean)
    await server.goBack(id)
    expect((await read()).readings).toEqual(journal.readings)
  })

  it('une personne citée est cherchée dans le nouveau fichier : un cas douteux pose la question', async () => {
    const anne = (await server.people(id, 'anne'))[0]!.id
    await add({ personIds: [anne] })
    const job = await server.importFile(id, file(...person('I3', 'Jean /Témoin/', '12 MAR 1802'), ...person('P1', 'Anne /Fictif/', '1775'), ...person('P2', 'Anne /Fictif/', 'ABT 1775')))
    expect(job).toMatchObject({ preview: { questions: [{ person: { id: anne }, isMarked: false, isSought: true, candidates: [{}, {}] }] } })
  })
})

describe('un journal privé', () => {
  const SECRET = 'CARNET-PRIVE'

  it('Claude ne le lit pas, mais ne renvoie plus à un registre déjà lu', async () => {
    id = await server.createTree()
    await server.importFile(id, file(...family, '1 MARR', '2 DATE 1800', '2 PLAC Testigny'))
    jean = (await server.people(id, 'jean'))[0]!.id
    await server.call('PATCH', `/trees/${id}`, { rootId: jean })
    const { token } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId: id, seesLiving: true }] })).body
    const { ask } = await connectClaude(server, clients, token)
    const wedding = expect.objectContaining({ act: 'Acte de mariage', place: 'Testigny' })
    expect((await ask('list_next_acts', { treeId: id })).value.people[0].acts).toContainEqual(wedding)
    await add({ kinds: ['marriage'], from: 1700, to: 1900, register: SECRET, note: SECRET, callNumber: SECRET, link: `https://example.org/${SECRET}` })
    const next = await ask('list_next_acts', { treeId: id })
    expect(next.value.people[0].acts).not.toContainEqual(wedding)
    const sites = async (site?: string) => ask('list_acts_by_site', { treeId: id, ...(site && { site }) })
    const listed = [await sites()]
    for (const { site } of listed[0]!.value.sites) listed.push(await sites(site))
    expect(JSON.stringify(listed)).not.toContain('Acte de mariage')
    const answers = [next, ...listed, await ask('list_trees', {}), await ask('get_person', { treeId: id, personId: jean }), await ask('list_gaps', { treeId: id }), await ask('get_statistics', { treeId: id })]
    expect(JSON.stringify(answers)).toContain('Jean Témoin')
    expect(JSON.stringify(answers)).not.toContain(SECRET)
  })

  it.each(['reader', 'contributor', 'editor'])('un invité « %s » n’en voit rien, même s’il voit les personnes vivantes', async (role) => {
    const online = await startTestServer({ access })
    const owner = new Browser(online)
    await owner.signIn(ownerProfile)
    const json = async (one: Browser, method: string, path: string, body?: unknown) => {
      const response = await one.request(method, `/api${path}`, body)
      return { status: response.status, text: await response.text() }
    }
    const tree = JSON.parse((await json(owner, 'POST', '/trees', { name: 'Arbre fictif', color: 'teal' })).text).id as number
    expect((await json(owner, 'POST', `/trees/${tree}/start`, { person: { given: 'Jean', surname: 'Témoin', sex: 'M', birth: { date: '1802', place: '' }, isDead: true, death: { date: '', place: '' } } })).status).toBe(200)
    expect((await json(owner, 'POST', `/trees/${tree}/readings`, reading({ register: SECRET }))).text).toContain(SECRET)
    await json(owner, 'POST', `/trees/${tree}/shares`, { email: 'cousine@example.com', role, seesLiving: true, canDownload: true })

    const guest = new Browser(online)
    await guest.signIn({ sub: 'google-cousine', email: 'cousine@example.com' })
    expect((await json(guest, 'GET', `/trees/${tree}/readings`)).status).toBe(403)
    for (const [method, path] of [['POST', ''], ['PUT', '/1'], ['DELETE', '/1']] as const) expect((await json(guest, method, `/trees/${tree}/readings${path}`, reading())).status).toBe(403)
    for (const path of ['', '/compact', '/acts']) {
      const { status, text } = await json(guest, 'GET', `/trees/${tree}${path}`)
      expect([path, status]).toEqual([path, 200])
      expect(text).not.toContain(SECRET)
    }
    expect((await json(owner, 'GET', `/trees/${tree}/readings`)).text).toContain(SECRET)
    online.close()
  })
})
