import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { file, located, person } from '../../tests/support/family.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
beforeEach(async () => {
  server = await startTestServer()
})
afterEach(() => server.close())

describe('position des lieux', () => {
  /** Position de chaque lieu, par nom. */
  const positions = async (id: number) => {
    const { places = [], positions: known = {} } = await server.compact(id)
    return Object.fromEntries(places.map((place, rank) => [place, known[rank]]))
  }

  it('lit celles du fichier, et ignore celles qui n’ont pas de sens', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...located))
    expect(await positions(id)).toEqual({
      'Villefictive, France': { at: [49.44, 1.1], source: 'file' }, 'Testigny, France': undefined, Ailleurs: undefined, 'Bourg-Fictif': { at: [-20.88, -55.45], source: 'file' },
    })
  })

  it('garde un lieu placé à la main après un réimport, et le rend à la position du fichier', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...located))
    expect((await server.locate(id, 'Villefictive, France', [48.5, -2.25])).status).toBe(204)
    expect((await server.locate(id, 'Testigny, France', [10, 20])).status).toBe(204)
    await server.importFile(id, file(...located, ...person('I2', 'Anne /Fictif/')))
    await server.confirm(id)
    expect(await positions(id)).toMatchObject({ 'Villefictive, France': { at: [48.5, -2.25], source: 'manual' }, 'Testigny, France': { at: [10, 20], source: 'manual' } })
    await server.locate(id, 'Villefictive, France', null)
    await server.locate(id, 'Testigny, France', null)
    expect(await positions(id)).toMatchObject({ 'Villefictive, France': { at: [49.44, 1.1], source: 'file' } })
    expect((await positions(id))['Testigny, France']).toBeUndefined()
  })

  it('retient si une position choisie à la main est approximative', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...located))
    await server.locate(id, 'Testigny, France', [10, 20], true)
    await server.locate(id, 'Ailleurs', [10, 20], false)
    expect(await positions(id)).toMatchObject({ 'Testigny, France': { isApproximate: true }, Ailleurs: { isApproximate: false } })
    expect((await server.locate(id, 'Ailleurs', [10, 20], 'oui')).status).toBe(400)
  })

  it('donne le lieu d’une résidence ou d’un recensement daté', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...person('I1', 'Jean /Témoin/', '1802'), '1 RESI', '2 DATE 1830', '2 PLAC Testigny'))
    const { people, places } = await server.compact(id)
    expect(people[0]!.signs).toEqual([{ tag: 'RESI', date: '1830', place: places!.indexOf('Testigny') }])
  })

  it('refuse une position ou un lieu qui n’existe pas', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...located))
    for (const position of [undefined, [91, 0], ['49', 1], [1], 'ici']) expect((await server.locate(id, 'Villefictive, France', position)).status).toBe(400)
    expect((await server.locate(id, 'Nulle part', [1, 1])).status).toBe(404)
  })
})
