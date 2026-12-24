import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ancestorsOf } from '../../core/tree/ancestors.ts'
import { indexTree } from '../../core/tree/compact.ts'
import type { ProposalList } from '../../core/proposals/proposals.ts'
import { displayName } from '../../core/text/names.ts'
import { adoption } from '../../tests/support/adoption.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { file } from '../../tests/support/family.ts'
import { contentOf } from '../../tests/support/same-tree.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
const clients: Client[] = []
beforeEach(async () => {
  server = await startTestServer()
})
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  server.close()
})

async function open(kind: Parameters<typeof adoption>[0]) {
  const id = await server.createTree('Famille fictive')
  await server.importFile(id, file(...adoption(kind)))
  const { people } = await server.compact(id)
  const of = (name: string) => people.find((one) => displayName(one) === name)!.id
  const [luc, anne, paul, jean] = ['Luc Naissant', 'Anne Fictif', 'Paul Adoptant', 'Jean Naissant'].map(of) as [number, number, number, number]
  const sosa = async () => Object.fromEntries([...ancestorsOf(indexTree(await server.compact(id)), jean).numbers].map(([one, numbers]) => [one, numbers.map(Number)]))
  return { id, luc, anne, paul, jean, sosa }
}
async function claudeOn(treeId: number) {
  const { token } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId }] })).body as { token: string }
  const { ask } = await connectClaude(server, clients, token)
  const { sessionId } = (await ask('start_session', { treeId, title: 'Adoption de Jean' })).value as { sessionId: number }
  return { ask, own: { treeId, sessionId, reason: 'Jugement fictif' } }
}
const pending = async (id: number) => ((await server.call('GET', `/trees/${id}/proposals`)).body as ProposalList).sessions.flatMap(({ proposals }) => proposals)
const accept = async (id: number) =>
  server.call('POST', `/trees/${id}/proposals/accept`, { proposals: (await pending(id)).map((one) => ({ id: one.id, revision: one.revision })) })

describe('famille d’un enfant adopté', () => {
  it.each(['couple', 'alone'] as const)('s’exporte puis se réimporte à l’identique (%s)', async (kind) => {
    const { id, luc, anne, paul, jean, sosa } = await open(kind)
    expect(await sosa()).toEqual({ [jean]: [1], [luc]: [2], [anne]: [3] })
    const home = (await server.compact(id)).families.find(({ adopters }) => adopters)!
    expect(home).toMatchObject({ pedigrees: { [jean]: 'ADOPTED' }, adopters: { [jean]: [paul] } })
    const details = await server.details(id, jean)
    expect(details.names.map(({ text, label }) => [text, label])).toEqual([['Jean Naissant', 'Nom de naissance'], ['Jean Adoptant', 'Nom d’adoption']])
    expect(details.events.find(({ tag }) => tag === 'ADOP')).toMatchObject({ label: 'Adoption (simple)', adopterIds: [paul] })

    for (const format of ['ged7', 'gdz']) {
      const { content } = await server.exportTree(id, format)
      const again = await server.createTree(`Copie ${format}`)
      expect(await server.importFile(again, content, format === 'gdz' ? 'copie.gdz' : 'copie.ged')).toBeNull()
      expect(contentOf(server, again)).toEqual(contentOf(server, id))
    }
    // La version 5.5.1 garde aussi le nom, l'adoption et qui adopte.
    const old = await server.createTree('Copie 5.5.1')
    await server.importFile(old, (await server.exportTree(id, 'ged551')).content, 'copie.ged')
    const { records } = contentOf(server, old)
    expect(records).toEqual(expect.arrayContaining(contentOf(server, id).records))
  })

  it('se saisit à la main : le nom de naissance reste le nom principal, et les ancêtres ne changent pas', async () => {
    const { id, luc, anne, paul, jean, sosa } = await open('before')
    const before = await sosa()
    const untouched = (await server.details(id, luc)).editable![0]!.revision
    const [record] = (await server.details(id, jean)).editable!
    expect((await server.edit(id, jean, { kind: 'identity', sex: 'M', names: [...record!.names, { at: null, given: 'Jean', surname: 'Adoptant', nickname: '', type: 'ADOPTION' }] })).status).toBe(200)
    expect((await server.details(id, jean)).names.map(({ text }) => text)).toEqual(['Jean Naissant', 'Jean Adoptant'])
    expect((await server.relate(id, { kind: 'parent', of: jean, familyId: null, who: { id: paul }, pedigree: 'adopted' })).status).toBe(200)

    const { origins } = (await server.details(id, jean)).editable![0]!
    const home = origins!.find(({ pedigree }) => pedigree === 'ADOPTED')!
    expect(origins).toHaveLength(2)
    expect(home.partners).toEqual([{ id: paul, side: 'HUSB' }])
    const event = { tag: 'ADOP', type: '', value: '', date: '', place: '', cause: '', notes: [], adoption: { family: home.family, by: 'HUSB' as const } }
    expect((await server.edit(id, jean, { kind: 'event', at: null, event })).status).toBe(200)
    expect((await server.details(id, jean)).events.find(({ tag }) => tag === 'ADOP')).toMatchObject({ label: 'Adoption', adopterIds: [paul], citations: [] })
    expect(await sosa()).toEqual(before)
    expect(before).toEqual({ [jean]: [1], [luc]: [2], [anne]: [3] })
    expect((await server.details(id, luc)).editable![0]!.revision).toBe(untouched)
  })
})

describe('ce que Claude propose', () => {
  it('attend la validation, puis ajoute le nom, l’adoption et qui adopte', async () => {
    const { id, luc, anne, paul, jean, sosa } = await open('before')
    const { ask, own } = await claudeOn(id)
    const before = contentOf(server, id)
    const compact = await server.compact(id)
    expect((await ask('propose_name', { ...own, personId: jean, surname: 'Adoptant', otherNameKind: 'ADOPTION' })).value).toMatchObject({ title: 'Nom d’adoption de Jean Naissant : Jean Adoptant' })
    expect((await ask('propose_event', { ...own, person: { personId: jean }, event: 'ADOP', typeName: 'plénière', adopters: [{ personId: paul }] })).isError).toBe(false)
    expect(await server.compact(id)).toEqual(compact)
    expect(contentOf(server, id)).toEqual(before)

    const list = await pending(id)
    expect(list.map(({ title, problem }) => [title, problem])).toEqual([['Nom d’adoption de Jean Naissant : Jean Adoptant', ''], ['Adoption de Jean Naissant', '']])
    expect((await accept(id)).status).toBe(200)
    const sheet = (await ask('get_person', { treeId: id, personId: jean })).value as { names: unknown[]; events: unknown[]; family: { parents: unknown[] } }
    expect(sheet.names).toMatchObject([{ name: 'Jean Naissant' }, { name: 'Jean Adoptant', kind: 'Nom d’adoption' }])
    expect(sheet.events).toEqual(expect.arrayContaining([expect.objectContaining({ event: 'Adoption (plénière)', adoptedBy: [{ id: paul, name: 'Paul Adoptant' }] })]))
    expect(sheet.family.parents).toEqual([
      { people: [{ id: luc, name: 'Luc Naissant' }, { id: anne, name: 'Anne Fictif' }], filiation: 'BIRTH' }, { people: [{ id: paul, name: 'Paul Adoptant' }], filiation: 'ADOPTED' },
    ])
    expect(await sosa()).toEqual({ [jean]: [1], [luc]: [2], [anne]: [3] })
  })

  it('refuse ce qui ferait d’un parent de naissance un parent adoptif, et un adoptant hors d’une adoption', async () => {
    const { id, anne, paul, jean } = await open('before')
    const { ask, own } = await claudeOn(id)
    expect((await ask('propose_event', { ...own, person: { personId: jean }, event: 'ADOP', adopters: [{ personId: anne }] })).text).toContain('déjà son parent')
    expect((await ask('propose_event', { ...own, person: { personId: jean }, event: 'OCCU', value: 'meunier', adopters: [{ personId: paul }] })).text).toContain('que pour une adoption')
    expect((await ask('propose_name', { ...own, personId: jean, surname: 'Adoptant', sex: 'M', otherNameKind: 'ADOPTION' })).text).toContain('se propose seul')
    expect(await pending(id)).toEqual([])
  })

  it('dit qui adopte sur une adoption déjà dans l’arbre', async () => {
    const { id, paul, jean } = await open('couple')
    const { ask, own } = await claudeOn(id)
    const { events } = (await ask('get_person', { treeId: id, personId: jean })).value as { events: { event: string; eventId: string }[] }
    const { eventId } = events.find(({ event }) => event.startsWith('Adoption'))!
    await ask('propose_event', { ...own, person: { personId: jean }, eventId, typeName: 'plénière', adopters: [{ personId: paul }] })
    const [one] = await pending(id)
    expect(one).toMatchObject({ title: 'Adoption de Jean Naissant, à corriger', problem: '' })
    expect(one!.records).toHaveLength(1)
    expect((await accept(id)).status).toBe(200)
    expect((await server.details(id, jean)).events.find(({ tag }) => tag === 'ADOP')).toMatchObject({ label: 'Adoption (plénière)', adopterIds: [paul] })
  })
})
