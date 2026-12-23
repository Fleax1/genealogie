import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_LIMITS, findIssues, splitIssues, type Checks } from '../../core/research/checks.ts'
import { gregorianToJdn } from '../../core/dates/calendars.ts'
import { indexTree } from '../../core/tree/compact.ts'
import { file, person } from '../../tests/support/family.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'

/** Jean meurt avant de naître, Anne a deux naissances, et leur mariage a deux dates. */
const wrong = [
  ...person('I1', 'Jean /Témoin/', '1850'), '1 DEAT', '2 DATE 1820',
  ...person('I2', 'Anne /Fictif/', '1851'), '1 BIRT', '2 DATE 1853', '1 CHR', '2 DATE 1849',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 1872', '1 MARR', '2 DATE 1874',
]
const TODAY = gregorianToJdn(2026, 12, 23)

let server: TestServer
let id: number
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, file(...wrong))
})
afterEach(() => server.close())
const url = (treeId = id) => `/trees/${treeId}/checks`
const read = async (treeId = id) => (await server.call('GET', url(treeId))).body as Checks
const issues = async () => findIssues(indexTree(await server.compact(id)), TODAY)
const send = async (rule = 'death-before-birth', isNormal = true, treeId = id) => {
  const { personIds, print } = (await issues()).find((one) => one.rule === rule)!
  return server.call('POST', url(treeId), { rule, personIds, print, isNormal })
}

describe('contrôles de cohérence', () => {
  it('lit les dates en double du fichier', async () => {
    expect((await issues()).map(({ rule, facts }) => [rule, ...facts.map(({ date }) => date)])).toEqual([
      ['death-before-birth', '1850', '1820'], ['rite-order', '1851', '1849'], ['two-dates', '1872', '1874'],
    ])
  })

  it('retient un point jugé normal, avec son auteur, puis le signale de nouveau', async () => {
    expect(await read()).toEqual({ limits: DEFAULT_LIMITS, exceptions: [] })
    const { status, body } = await send()
    expect(status).toBe(200)
    expect((await send()).body).toEqual(body)
    expect(splitIssues(await issues(), body.exceptions).normal.map(({ rule }) => rule)).toEqual(['death-before-birth'])
    expect(server.db.$client.prepare('SELECT author_id, origin, status FROM check_exceptions').all()).toEqual([{ author_id: 'local', origin: 'manual', status: 'official' }])
    expect((await send('death-before-birth', false)).body.exceptions).toEqual([])
  })

  it('garde les seuils d’un arbre, sans toucher à ceux d’un autre', async () => {
    const other = await server.createTree('Autre')
    const limits = { ...DEFAULT_LIMITS, mother: 55 }
    expect((await server.call('PUT', `${url()}/limits`, limits)).body).toEqual({ limits, exceptions: [] })
    expect((await server.call('PUT', `${url()}/limits`, { ...limits, life: 110 })).status).toBe(200)
    expect((await read()).limits).toEqual({ ...limits, life: 110 })
    expect((await read(other)).limits).toEqual(DEFAULT_LIMITS)
  })

  it('refuse ce qui est mal formé ou d’un autre arbre, sans rien écrire', async () => {
    const other = await server.createTree('Autre')
    expect((await send('death-before-birth', true, other)).status).toBe(404)
    for (const body of [{}, { rule: 'autre', personIds: [1], print: '0123456789abcdef', isNormal: true }, { rule: 'loop', personIds: [1], print: '0123456789abcdef' }]) expect((await server.call('POST', url(), body)).status).toBe(400)
    expect((await server.call('PUT', `${url()}/limits`, { mother: 55 })).status).toBe(400)
    expect(await read()).toEqual({ limits: DEFAULT_LIMITS, exceptions: [] })
  })

  it('garde tout après un réimport et un retour en arrière. Un point dont la date a changé revient', async () => {
    await server.call('PUT', `${url()}/limits`, { ...DEFAULT_LIMITS, mother: 55 })
    await send()
    const before = await read()
    await server.importFile(id, file(...wrong.map((line) => line.replace('2 DATE 1820', '2 DATE 1821'))))
    expect(await server.confirm(id)).toBeNull()
    expect(await read()).toEqual(before)
    expect(splitIssues(await issues(), before.exceptions).normal).toEqual([])
    await server.goBack(id)
    expect(await read()).toEqual(before)
    expect(splitIssues(await issues(), before.exceptions).normal).toHaveLength(1)
  })
})
