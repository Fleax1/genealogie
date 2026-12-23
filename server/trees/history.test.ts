import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TreeHistory } from '../../core/edit/changes.ts'
import type { EventInput } from '../../core/edit/edit.ts'
import type { PersonDetails } from '../../core/tree/person-details.ts'
import type { EditAnswer } from '../../core/tree/trees.ts'
import { file, person, witnesses } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
let id: number
let jean: number
const content = file(...witnesses, '0 @S1@ SOUR', '1 TITL Registre')
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, content)
  jean = (await server.people(id, 'jean'))[0]!.id
})
afterEach(() => server.close())

const event = (tag: string, change: Partial<EventInput> = {}): EventInput => ({ tag, type: '', value: '', date: '', place: '', cause: '', notes: [], ...change })
const add = (input: EventInput) => ({ kind: 'event' as const, at: null, event: input })
/** Contenu de l'arbre, sans l'historique ni la date de dernière modification. */
const contentOf = (tree = id) => {
  const tables = Object.entries(dumpTree(server.db, tree))
  return Object.fromEntries(tables.filter(([name]) => !['changes', 'change_records', 'trees'].includes(name)))
}
const birthOf = async () => (await server.details(id, jean)).editable![0]!.events.find(({ input }) => input.tag === 'BIRT')!

describe('modifier une fiche', () => {
  it('met à jour la fiche, l’arbre, la recherche et la liste des arbres', async () => {
    const { at, input } = await birthOf()
    const { version } = await server.tree(id)
    const answer = await server.edit(id, jean, { kind: 'event', at, event: { ...input, date: '14 brumaire an IX', place: ' Testigny ,  France' } })
    expect(answer).toMatchObject({ status: 200, body: { changeId: expect.any(Number) } })
    expect((answer.body as EditAnswer).tree.version).not.toBe(version)
    const tree = await server.compact(id)
    const compact = tree.people.find((one) => one.id === jean)!
    expect(compact).toMatchObject({ life: expect.stringContaining('1800'), birth: { date: 'FRENCH_R 14 BRUM 9' } })
    expect(tree.places![compact.birth!.place!]).toBe('Testigny, France')
    // La marraine reste reliée à la naissance.
    expect((await server.details(id, jean)).events[0]).toMatchObject({ tag: 'BIRT', associates: [{ role: 'Marraine' }] })

    const { names } = (await server.details(id, jean)).editable![0]!
    await server.edit(id, jean, { kind: 'identity', names: [{ ...names[0]!, given: 'Gaspard' }], sex: 'M' })
    expect((await server.people(id, 'gaspard')).map((one) => one.id)).toEqual([jean])
    expect((await server.call('GET', '/search?q=gaspard')).body.total).toBe(1)
    expect((await server.call('GET', '/search?q=jean')).body.total).toBe(0)
  })

  it('donne la même base qu’un import du même contenu', async () => {
    const { at, input } = await birthOf()
    await server.edit(id, jean, { kind: 'event', at, event: { ...input, date: '13 mars 1802' } })
    const anne = (await server.people(id, 'anne'))[0]!.id
    const union = (await server.details(id, anne)).editable![1]!
    await server.edit(id, anne, { kind: 'event', at: union.events[0]!.at, event: { ...union.events[0]!.input, place: 'Testigny' } }, 1)

    const other = await server.createTree()
    await server.importFile(other, content.replace('12 MAR 1802', '13 MAR 1802').replace('2 DATE 1800', '2 DATE 1800\n2 PLAC Testigny'))
    const [mine, theirs] = [await server.compact(id), await server.compact(other)]
    const shift = theirs.people[0]!.id - mine.people[0]!.id
    const readings = (tree: number, offset: number) => ['individuals', 'names', 'events', 'associations', 'family_members'].map((table) =>
      (contentOf(tree)[table] as Record<string, number>[]).map((row) => {
        const own = { ...row, tree_id: 0 } as Record<string, number>
        for (const key of ['id', 'record_id', 'individual_id', 'family_id']) if (key in own) own[key]! -= offset
        return own
      }))
    expect(readings(id, 0)).toEqual(readings(other, shift))
  })

  it('refuse une fiche qui a changé entre-temps, et n’écrit rien', async () => {
    const { recordId, revision } = (await server.details(id, jean)).editable![0]!
    const send = (edit: unknown, own = revision, target = recordId) => server.call('POST', `/trees/${id}/records/${target}/edits`, { revision: own, edit })
    expect((await send(add(event('OCCU', { value: 'meunier' })))).status).toBe(200)
    const before = dumpTree(server.db, id)
    expect((await send(add(event('OCCU', { value: 'laboureur' })))).status).toBe(409)
    expect((await send(add(event('OCCU')), (await server.details(id, jean)).editable![0]!.revision)).body.error).toMatch(/vide/)
    expect((await send({ kind: 'autre' })).status).toBe(400)
    expect((await send(add(event('DEAT')), revision, 999_999)).status).toBe(404)
    const source = server.db.$client.prepare(`SELECT id FROM records WHERE kind = 'SOUR'`).get() as { id: number }
    expect((await send(add(event('DEAT')), revision, source.id)).status).toBe(404)
    expect(dumpTree(server.db, id)).toEqual(before)
  })

  it('n’enregistre rien quand rien n’a changé', async () => {
    const { at, input } = await birthOf()
    const before = dumpTree(server.db, id)
    expect(await server.edit(id, jean, { kind: 'event', at, event: input })).toMatchObject({ status: 200, body: { changeId: null } })
    expect(dumpTree(server.db, id)).toEqual(before)
  })

  it('ne touche pas à une fiche d’un autre arbre', async () => {
    const other = await server.createTree()
    await server.importFile(other, content)
    const before = dumpTree(server.db, other)
    const target = (await server.details(other, (await server.people(other, 'jean'))[0]!.id)).editable![0]!
    expect((await server.call('POST', `/trees/${id}/records/${target.recordId}/edits`, { revision: target.revision, edit: add(event('DEAT')) })).status).toBe(404)
    const { body } = await server.edit(id, jean, add(event('DEAT')))
    expect((await server.undo(other, body.changeId)).status).toBe(404)
    expect(dumpTree(server.db, other)).toEqual(before)
  })
})

describe('historique', () => {
  it('annuler redonne exactement la fiche d’avant, et l’annulation s’annule aussi', async () => {
    const before = contentOf()
    const { at } = await birthOf()
    const { body } = await server.edit(id, jean, { kind: 'delete-event', at })
    const deleted = contentOf()
    expect(deleted).not.toEqual(before)
    const undone = await server.undo(id, body.changeId)
    expect(contentOf()).toEqual(before)
    expect((await server.history(id)).changes).toMatchObject([
      { isUndo: true, state: 'undoable', author: 'me', records: [{ personIds: [jean], lines: [{ label: 'Naissance', after: '12 mars 1802' }] }] },
      { isUndo: false, state: 'undone', records: [{ lines: [{ label: 'Naissance', before: '12 mars 1802' }] }] },
    ])
    expect((await server.undo(id, body.changeId)).status).toBe(409)
    await server.undo(id, undone.body.changeId)
    expect(contentOf()).toEqual(deleted)
  })

  it('s’annule du plus récent au plus ancien', async () => {
    const before = contentOf()
    const first = (await server.edit(id, jean, add(event('OCCU', { value: 'meunier' })))).body.changeId
    const second = (await server.edit(id, jean, add(event('DEAT', { date: '1850' })))).body.changeId
    expect((await server.history(id)).changes.map(({ state }) => state)).toEqual(['undoable', 'covered'])
    expect((await server.undo(id, first)).body.error).toMatch(/plus récents/)
    expect((await server.undo(id, second)).status).toBe(200)
    expect((await server.undo(id, first)).status).toBe(200)
    expect(contentOf()).toEqual(before)
  })

  it('se lit par personne, unions comprises, et par pages', async () => {
    const [anne, rose] = [(await server.people(id, 'anne'))[0]!.id, (await server.people(id, 'rose'))[0]!.id]
    await server.edit(id, rose, add(event('DEAT')))
    await server.edit(id, anne, add(event('DIV', { date: '1810' })), 1)
    const pierre = (await server.people(id, 'pierre'))[0]!.id
    expect((await server.history(id, pierre)).changes).toMatchObject([{ records: [{ personIds: [pierre, anne], lines: [{ label: 'Divorce', after: '1810' }] }] }])
    expect((await server.history(id, jean)).changes).toEqual([])

    for (let rank = 0; rank < 50; rank++) await server.edit(id, jean, add(event('OCCU', { value: `métier ${rank}` })))
    const page = await server.history(id)
    expect([page.changes.length, page.hasMore]).toEqual([50, true])
    const next = (await server.call('GET', `/trees/${id}/changes?before=${page.changes.at(-1)!.id}`)).body as TreeHistory
    expect([next.changes.length, next.hasMore]).toEqual([2, false])
  })

  it('un réimport garde les fiches modifiées et l’historique, sans pouvoir l’annuler', async () => {
    const { body } = await server.edit(id, jean, add(event('DEAT', { date: '1850' })))
    const back = (await server.edit(id, (await server.people(id, 'rose'))[0]!.id, add(event('DEAT')))).body.changeId
    await server.undo(id, back)
    const job = await server.importFile(id, content)
    // Rose est revenue à ce que disait le fichier : elle ne compte pas.
    expect(job).toMatchObject({ state: 'confirm', preview: { edited: 1, isSameFile: true } })
    // Pendant que l'import attend, une saisie serait perdue sans être annoncée.
    expect((await server.edit(id, jean, add(event('OCCU', { value: 'meunier' })))).status).toBe(409)
    expect((await server.undo(id, body.changeId)).status).toBe(409)
    expect(await server.confirm(id)).toBeNull()
    expect((await server.details(id, jean)).events.map(({ tag }) => tag)).toContain('DEAT')
    const { changes } = await server.history(id)
    expect(changes.map(({ state }) => state)).toEqual(['replaced', 'replaced', 'replaced'])
    expect((await server.undo(id, body.changeId)).status).toBe(409)
    expect(await server.importFile(id, content)).toMatchObject({ preview: { edited: 1, points: { conflict: 0, changed: 0, added: 0, removed: 0 } } })
  })
})

describe('invité', () => {
  it('modifie, signe ses changements, et l’arbre masqué suit aussitôt', async () => {
    const online = await startTestServer({ access })
    try {
      const owner = new Browser(online)
      await owner.signIn(ownerProfile)
      const post = async <T>(one: Browser, path: string, body: unknown = {}) => (await (await one.request('POST', `/api${path}`, body)).json()) as T
      const get = async <T>(one: Browser, path: string) => (await (await one.request('GET', `/api${path}`)).json()) as T
      const { id: tree } = await post<{ id: number }>(owner, '/trees', { name: 'A', color: 'teal' })
      const upload = await online.app.request(`${access.publicUrl}/api/trees/${tree}/import?name=a.ged`, {
        method: 'POST', headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: owner.cookie, 'content-type': 'application/octet-stream' },
        body: file(...person('I1', 'Paul /Témoin/', '1950')),
      })
      expect(upload.status).toBe(202)
      await vi.waitFor(async () => expect((await get<{ import: unknown }>(owner, `/trees/${tree}`)).import).not.toBeNull(), { timeout: 5000 })
      const guests: Browser[] = []
      for (const role of ['editor', 'reader'] as const) {
        const email = `${role}@example.com`
        await post(owner, `/trees/${tree}/shares`, { email, role, seesLiving: role === 'editor' })
        const guest = new Browser(online)
        await guest.signIn({ sub: `google-${role}`, email })
        guests.push(guest)
      }
      const [editor, reader] = guests as [Browser, Browser]
      const people = async (one: Browser) => (await get<{ people: { id: number; isHidden?: true }[] }>(one, `/trees/${tree}/compact`)).people
      const [paul] = await people(reader)
      expect(paul!.isHidden).toBe(true)

      const [record] = (await get<PersonDetails>(editor, `/trees/${tree}/people/${paul!.id}`)).editable!
      const { changeId } = await post<EditAnswer>(editor, `/trees/${tree}/records/${record!.recordId}/edits`, { revision: record!.revision, edit: add(event('DEAT', { date: '1999' })) })
      expect(changeId).toEqual(expect.any(Number))
      // Décédé, il n'est plus masqué. L'annulation le masque de nouveau.
      expect((await people(reader))[0]!.isHidden).toBeUndefined()
      expect((await get<TreeHistory>(owner, `/trees/${tree}/changes`)).changes).toMatchObject([{ author: 'guest', email: 'editor@example.com' }])
      await post(owner, `/trees/${tree}/changes/${changeId}/undo`)
      expect((await people(reader))[0]!.isHidden).toBe(true)
      expect(await get<TreeHistory>(editor, `/trees/${tree}/changes`)).toMatchObject({ changes: [{ author: 'owner' }, { author: 'me' }] })
      expect(JSON.stringify(await get(editor, `/trees/${tree}/changes`))).not.toContain('@example.com')
    } finally {
      vi.unstubAllGlobals()
      online.close()
    }
  })
})
