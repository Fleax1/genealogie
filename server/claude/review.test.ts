import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { NewClaudeLink } from '../../core/proposals/claude-link.ts'
import type { Checks } from '../../core/research/checks.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { file, person, witnesses } from '../../tests/support/family.ts'
import { livingFamily, REVEALING } from '../../tests/support/living.ts'
import { snapshot, startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
const clients: Client[] = []
beforeEach(async () => {
  server = await startTestServer()
})
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  server.close()
})
const connect = async (treeId: number, seesLiving = false) => {
  const { token } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId, seesLiving }] })).body as NewClaudeLink
  return (await connectClaude(server, clients, token)).ask
}
const idOf = async (treeId: number, name: string) => (await server.people(treeId, name))[0]!.id

describe('ce que l’appli a repéré, pour Claude', () => {
  it('donne les incohérences, avec les seuils de l’arbre et sans celles jugées normales', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...person('I1', 'Jean /Témoin/', '1700'), '1 DEAT', '2 DATE 1803', ...person('I2', 'Luc /Fictif/', '1850'), '1 DEAT', '2 DATE 1840'))
    const [jean, luc] = [await idOf(id, 'jean'), await idOf(id, 'luc')]
    const ask = await connect(id)
    const problems = async () => (await ask('list_issues', { treeId: id })).value.issues.map(({ people }: { people: { id: number }[] }) => people[0]!.id)
    expect(await problems()).toEqual([luc])
    const { limits } = (await server.call('GET', `/trees/${id}/checks`)).body as Checks
    const saved = await server.call('PUT', `/trees/${id}/checks/limits`, { ...limits, life: 100 })
    expect(saved.status).toBe(200)
    expect(await problems()).toEqual([luc, jean])
    expect((await ask('get_person', { treeId: id, personId: luc })).value.issues).toMatchObject([{ problem: 'Décès avant la naissance' }])
    // Une date corrigée fait disparaître le point dès la question suivante.
    await server.edit(id, luc, { kind: 'delete-event', at: 2 })
    expect(await problems()).toEqual([jean])
    expect((await ask('get_person', { treeId: id, personId: luc })).value).not.toHaveProperty('issues')
  })

  it('donne les doublons, sans les paires jugées différentes', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...person('I1', 'Jean /Témoin/', '12 MAR 1802'), ...person('I2', 'Jean /Témoin/', '12 MAR 1802')))
    const ask = await connect(id)
    const { value } = await ask('list_duplicates', { treeId: id })
    expect(value).toMatchObject({ total: 1, pairs: [{ level: 'probable' }] })
    const [a, b] = value.pairs[0].people.map((one: { id: number }) => one.id)
    expect((await ask('get_person', { treeId: id, personId: a })).value.possibleDuplicates).toMatchObject([{ with: [{ id: b }] }])
    expect((await server.call('POST', `/trees/${id}/duplicates`, { personIds: [a, b], isDistinct: true })).status).toBe(200)
    expect((await ask('list_duplicates', { treeId: id })).value).toMatchObject({ total: 0, judgedDifferent: 1 })
  })

  it('donne les témoins qui reviennent, et ne change rien à l’arbre', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...witnesses))
    const [jean, rose] = [await idOf(id, 'jean'), await idOf(id, 'rose')]
    const ask = await connect(id)
    const before = snapshot(server, id)
    const around = (await ask('list_recurring_witnesses', { treeId: id, personIds: [jean] })).value
    expect(around).toMatchObject({ witnesses: [{ id: rose, acts: expect.arrayContaining([expect.objectContaining({ role: 'Marraine' }), expect.objectContaining({ event: 'Mariage' })]) }] })
    expect((await ask('list_recurring_witnesses', { treeId: id })).value.witnesses[0]).toMatchObject({ id: rose })
    expect(snapshot(server, id)).toEqual(before)
  })

  it('refuse un arbre fermé ou une personne absente', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...witnesses))
    const ask = await connect(id)
    for (const name of ['list_issues', 'list_duplicates', 'list_recurring_witnesses']) {
      expect(await ask(name, { treeId: id + 1 }), name).toMatchObject({ isError: true })
      expect(await ask(name, { treeId: id, ...(name === 'list_recurring_witnesses' ? { personIds: [9999] } : { personId: 9999 }) }), name).toMatchObject({ isError: true })
    }
  })

  it('ne laisse rien passer d’une personne vivante, même citée comme témoin ou par un acte', async () => {
    const id = await server.createTree()
    // Léa, vivante, est témoin deux fois, une fois par sa fiche et une fois par son nom. Rose, décédée, l'est à deux actes de Léa.
    await server.importFile(id, livingFamily.replace('0 @F1@ FAM', [
      ...person('I6', 'Rose /Modèle/', '1880'), '1 DEAT', '2 DATE 1870', '2 ASSO @I3@', '3 ROLE WITN', '2 ASSO @VOID@', '3 PHRASE Léa Témoin', '3 ROLE WITN',
      '2 ASSO @I1@', '3 ROLE WITN', '1 BURI', '2 DATE 1871', '2 ASSO @VOID@', '3 PHRASE Léa Témoin', '3 ROLE WITN', '2 ASSO @I1@', '3 ROLE WITN',
      '0 @F1@ FAM'].join('\n')).replace('2 PLAC Cachebourg\n2 SOUR @S2@', '2 PLAC Cachebourg\n2 ASSO @I6@\n3 ROLE GODP\n2 SOUR @S2@').replace('2 ASSO @I1@\n3 ROLE WITN\n2 OBJE @O6@', '2 ASSO @I1@\n3 ROLE WITN\n2 ASSO @I6@\n3 ROLE WITN\n2 OBJE @O6@'))
    const everyone = await server.people(id)
    const read = async (seesLiving: boolean) => {
      const ask = await connect(id, seesLiving)
      const answers = [await ask('list_issues', { treeId: id }), await ask('list_duplicates', { treeId: id }), await ask('list_recurring_witnesses', { treeId: id })]
      for (const { id: personId } of everyone) {
        answers.push(await ask('list_issues', { treeId: id, personId }), await ask('list_duplicates', { treeId: id, personId }), await ask('list_recurring_witnesses', { treeId: id, personIds: [personId] }), await ask('get_person', { treeId: id, personId }))
      }
      expect(answers.filter(({ isError }) => isError)).toEqual([])
      return answers.map(({ text }) => text).join('\n')
    }
    const masked = await read(false)
    expect(masked).not.toMatch(REVEALING)
    expect(masked).toContain('Décès avant la naissance')
    expect(masked).toContain('"witnesses":[{"id"')
    expect(await read(true)).toMatch(REVEALING)
  })
})
