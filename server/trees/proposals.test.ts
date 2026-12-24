import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftTree } from '../../core/tree/drafts.ts'
import type { TreeHistory } from '../../core/edit/changes.ts'
import type { NewClaudeLink } from '../../core/proposals/claude-link.ts'
import type { Proposal, ProposalList, ProposalView } from '../../core/proposals/proposals.ts'
import type { EditAnswer, TreeSummary } from '../../core/tree/trees.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { family, file, person } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingFamily, REVEALING } from '../../tests/support/living.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
const clients: Client[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const client of clients.splice(0)) await client.close()
  server.close()
})

type Ask = Awaited<ReturnType<typeof connectClaude>>['ask']
const connect = async (treeId: number, seesLiving = false, name = 'Essai') => {
  const { token } = (await server.call('POST', '/claude', { name, trees: [{ treeId, seesLiving }] })).body as NewClaudeLink
  return (await connectClaude(server, clients, token)).ask
}
/** Ce que l'arbre contient, sans ce qui attend à part. */
const official = (id: number): Record<string, unknown[]> => ({ ...dumpTree(server.db, id), proposals: [], proposal_sessions: [] })
const idOf = async (id: number, name: string) => (await server.people(id, name))[0]!.id
const list = async (id: number, view = 'pending') => (await server.call('GET', `/trees/${id}/proposals?view=${view}`)).body as ProposalList
const views = async (id: number, view?: string) => (await list(id, view)).sessions.flatMap(({ proposals }) => proposals)
const accept = (id: number, some: readonly ProposalView[], correction?: Proposal) =>
  server.call('POST', `/trees/${id}/proposals/accept`, { proposals: some.map(({ id: one, revision }) => ({ id: one, revision })), correction })
const drafts = async (id: number) => (await server.call('GET', `/trees/${id}/drafts`)).body as DraftTree
const refuse = (id: number, ids: number[], reason = '') => server.call('POST', `/trees/${id}/proposals/refuse`, { ids, reason })

describe('sur ton ordinateur', () => {
  let id: number, jean: number, pierre: number, ask: Ask, sessionId: number
  const start = async (content = file(...family)) => {
    server = await startTestServer()
    id = await server.createTree()
    await server.importFile(id, content)
    ask = await connect(id)
    sessionId = (await ask('start_session', { treeId: id, title: 'Ascendance de Pierre' })).value.sessionId
  }
  beforeEach(async () => {
    await start()
    ;[jean, pierre] = [await idOf(id, 'jean'), await idOf(id, 'pierre')]
  })
  const propose = async (tool: string, input: Record<string, unknown>): Promise<number> => {
    const answer = await ask(tool, { treeId: id, sessionId, reason: 'Lu dans un registre fictif', ...input })
    expect(answer.text).toContain('proposalId')
    return answer.value.proposalId
  }
  const father = (of: Record<string, number>, given = 'Marc', more = {}) =>
    propose('propose_person', { given, surname: 'Témoin', sex: 'M', isDead: true, birthDate: 'vers 1740', relation: { kind: 'parent', of }, ...more })

  it('rien de ce que Claude propose n’entre dans l’arbre, et aucun outil ne valide', async () => {
    const before = official(id)
    const act = await propose('propose_source', { title: 'Mariage fictif', transcription: 'L’an 1765…', repository: 'Archives fictives' })
    const marc = await father({ personId: pierre }, 'Marc', { source: { proposalId: act, confidence: 'proven', page: 'vue 3' } })
    const luc = await father({ proposalId: marc }, 'Luc')
    await propose('propose_event', { person: { personId: jean }, event: 'DEAT', date: '3 mai 1870', place: 'Testigny' })
    await propose('propose_name', { personId: jean, given: 'Jean Baptiste' })
    await propose('propose_note', { person: { personId: jean }, text: 'Parti en 1830.' })
    await propose('propose_link', { person: { personId: pierre }, relation: { kind: 'parent', of: { personId: jean }, filiation: 'adopted' } })
    await ask('summarize_session', { treeId: id, sessionId, summary: 'Cherché à Testigny.' })
    await ask('withdraw_proposal', { treeId: id, proposalId: luc })
    expect(official(id)).toEqual(before)
    expect((await server.history(id)).changes).toEqual([])
    expect((await server.tree(id)).proposals).toBe(6)

    const { sessions } = await list(id)
    expect(sessions).toMatchObject([{ title: 'Ascendance de Pierre', summary: 'Cherché à Testigny.', linkName: 'Essai' }])
    const [source, first] = sessions[0]!.proposals
    expect(source).toMatchObject({ title: 'Source : Mariage fictif', problem: '', needs: [], neededBy: 1 })
    expect(first).toMatchObject({
      title: 'Marc Témoin, père de Pierre Témoin', needs: [{ id: act, title: 'Source : Mariage fictif' }], source: { proposalId: act, fields: { transcription: 'L’an 1765…' } }, isStale: false,
      proposal: { reason: 'Lu dans un registre fictif', quality: '3', page: 'vue 3' },
    })
    expect(first!.records.some(({ fate, names }) => fate === 'added' && Object.values(names).includes('Marc Témoin'))).toBe(true)
    // La source proposée est nommée, bien qu'elle ne soit pas encore dans l'arbre.
    expect(JSON.stringify(first!.records)).toContain('Mariage fictif')
  })

  it('valide une lignée en une fois, dans l’ordre, et garde Claude comme origine', async () => {
    const act = await propose('propose_source', { title: 'Mariage fictif' })
    const marc = await father({ personId: pierre }, 'Marc', { source: { proposalId: act, confidence: 'deduced' } })
    await father({ proposalId: marc }, 'Luc')
    const all = await views(id)
    expect((await accept(id, [all[2]!])).body.error).toContain('Valide d’abord « Source : Mariage fictif »')
    expect((await server.history(id)).changes).toEqual([])
    expect((await accept(id, all.toReversed())).status).toBe(200)

    expect(await views(id)).toEqual([])
    const luc = await idOf(id, 'luc')
    expect((await server.compact(id)).families).toHaveLength(3)
    const { changes } = await server.history(id)
    expect(changes).toHaveLength(3)
    expect(changes.every(({ isFromClaude, author }) => isFromClaude === true && author === 'me')).toBe(true)
    expect(server.db.$client.prepare('SELECT origin, status, author_id FROM records WHERE id = ?').get(luc)).toEqual({ origin: 'claude', status: 'official', author_id: 'local' })
    const decided = (await ask('list_proposals', { treeId: id })).value.sessions[0].proposals
    expect(decided).toMatchObject([{ state: 'accepted', actId: expect.any(Number) }, { state: 'accepted' }, { state: 'accepted', personId: luc }])
    expect((await server.details(id, await idOf(id, 'marc'))).about.citations).toMatchObject([{ title: 'Mariage fictif', quality: expect.any(String) }])
  })

  it('la même chose redemandée ne fait pas une deuxième proposition', async () => {
    const first = await propose('propose_source', { title: 'Mariage fictif' })
    const again = await ask('propose_source', { treeId: id, sessionId, reason: 'Retrouvé ailleurs', title: 'Mariage fictif' })
    expect(again.value).toMatchObject({ proposalId: first, alreadyPending: true })
    // Une autre précision, ou deux enfants sans prénom, sont bien deux propositions.
    expect(await propose('propose_source', { title: 'Mariage fictif', page: 'vue 2', callNumber: 'E 12' })).not.toBe(first)
    const child = { given: '', surname: 'Témoin', sex: 'U', isDead: true, relation: { kind: 'child', of: { personId: pierre } } }
    expect(await propose('propose_person', child)).not.toBe(await propose('propose_person', child))
  })

  it('la même chose déjà proposée deux fois entre une seule fois, et s’annule ensemble', async () => {
    // Des doublons d'avant cette règle attendent déjà : ils sont recopiés à la main.
    const copy = (one: number, content?: (text: string) => string) => {
      const row = server.db.$client.prepare('SELECT * FROM proposals WHERE id = ?').get(one) as Record<string, unknown>
      const rest: Record<string, unknown> = { ...row, content: content ? content(row.content as string) : row.content }
      delete rest.id
      return Number(server.db.$client.prepare(`INSERT INTO proposals (${Object.keys(rest).join(', ')}) VALUES (${Object.keys(rest).map(() => '?').join(', ')})`).run(...Object.values(rest)).lastInsertRowid)
    }
    const act = await propose('propose_source', { title: 'Mariage fictif' })
    const marc = await father({ personId: pierre }, 'Marc', { source: { proposalId: act, confidence: 'proven' } })
    const otherAct = copy(act)
    const otherMarc = copy(marc, (text) => text.replace(`{"proposal":${act}}`, `{"proposal":${otherAct}}`))
    await propose('propose_note', { person: { proposalId: otherMarc }, text: 'Une piste.' })
    const before = official(id)

    const seen = await views(id)
    expect(seen).toHaveLength(5)
    const { body } = await accept(id, seen.slice(0, 2))
    // Il ne reste que la note : elle s'appuie maintenant sur la personne ajoutée.
    const [note, ...others] = await views(id)
    expect(others).toEqual([])
    expect(note).toMatchObject({ needs: [], isStale: false, problem: '' })
    expect((await accept(id, [seen[2]!])).status).toBe(409)
    expect((await accept(id, [seen[0]!])).status).toBe(409)
    expect(await server.people(id, 'marc')).toHaveLength(1)
    expect((await server.history(id)).changes).toHaveLength(2)

    expect((await server.undo(id, body.changeId)).status).toBe(200)
    expect((await views(id)).map((one) => one.id)).toEqual(expect.arrayContaining([marc, otherMarc]))
    // Tout valider d'un coup n'en ajoute pas deux non plus.
    expect((await accept(id, await views(id))).status).toBe(200)
    expect(await server.people(id, 'marc')).toHaveLength(1)
    expect(await views(id)).toEqual([])
    expect(official(id)).not.toEqual(before)
  })

  it('valide ancêtre par ancêtre, puis annule et rétablit', async () => {
    const marc = await father({ personId: pierre })
    await father({ proposalId: marc }, 'Luc')
    const before = official(id)
    const { body } = await accept(id, (await views(id)).slice(0, 1))
    expect(body.personId).toBe(await idOf(id, 'marc'))
    const [left] = await views(id)
    expect(left).toMatchObject({ title: 'Luc Témoin, père de Marc Témoin', needs: [], isStale: false, problem: '' })

    const undone = (await server.undo(id, body.changeId)).body
    expect(official(id).records).toEqual(before.records)
    expect((await views(id)).map(({ state, needs }) => [state, needs.length])).toEqual([['pending', 0], ['pending', 1]])
    await server.undo(id, undone.changeId)
    expect((await views(id)).map(({ title }) => title)).toEqual(['Luc Témoin, père de Marc Témoin'])
    expect((await accept(id, await views(id))).status).toBe(200)
    // Le changement recouvert ne s'annule plus : l'arbre et la file restent d'accord.
    expect((await server.undo(id, body.changeId)).status).toBe(409)
    expect(await views(id)).toEqual([])
  })

  it('signale une proposition périmée, qui ne se valide plus telle quelle mais se corrige', async () => {
    await propose('propose_event', { person: { personId: jean }, event: 'DEAT', date: '1870' })
    const [seen] = await views(id)
    expect(seen).toMatchObject({ isStale: false, records: [{ lines: [{ after: '1870' }] }] })
    await server.edit(id, jean, { kind: 'event', at: null, event: { tag: 'OCCU', type: '', value: 'fileur', date: '', place: '', cause: '', notes: [] } })
    expect((await views(id))[0]).toMatchObject({ isStale: false, revision: seen!.revision })
    await server.edit(id, jean, { kind: 'event', at: null, event: { tag: 'DEAT', type: '', value: '', date: '1871', place: '', cause: '', notes: [] } })
    expect((await accept(id, [seen!])).status).toBe(409)
    const [stale] = await views(id)
    expect(stale).toMatchObject({ isStale: true, problem: '' })
    expect((await accept(id, [stale!])).body.error).toContain('périmée')
    expect((await ask('list_proposals', { treeId: id })).value.sessions[0].proposals).toMatchObject([{ isStale: true }])

    const { content } = stale!.proposal
    if (content.kind !== 'event') throw new Error('attendu')
    expect((await accept(id, [stale!], { ...stale!.proposal, content: { ...content, person: { id: pierre }, event: { ...content.event, date: '2 mai 1870' } } })).status).toBe(200)
    // Une correction ne change pas de qui la proposition parle.
    expect((await server.details(id, jean)).events.filter(({ tag }) => tag === 'DEAT').map(({ date }) => date)).toEqual(['2 MAY 1870', '1871'])
    expect((await views(id, 'decided'))[0]).toMatchObject({ state: 'accepted', isCorrected: true })
    expect((await ask('list_proposals', { treeId: id })).value.sessions[0].proposals).toMatchObject([{ correctedByUser: true }])
  })

  it('corrige la dernière d’une lignée en validant tout ce qu’il faut avant elle', async () => {
    const marc = await father({ personId: pierre })
    await father({ proposalId: marc }, 'Luc')
    const all = await views(id)
    const { content } = all[1]!.proposal
    if (content.kind !== 'person') throw new Error('attendu')
    expect((await accept(id, all, { ...all[1]!.proposal, content: { ...content, person: { ...content.person, given: 'Lucien' } } })).status).toBe(200)
    expect([(await server.people(id, 'marc')).length, (await server.people(id, 'lucien')).length]).toEqual([1, 1])
    expect((await views(id, 'decided')).map(({ isCorrected }) => isCorrected).toSorted()).toEqual([false, true])
  })

  it('refuse avec un motif que Claude relit, et met en attente ce qui en dépend', async () => {
    const marc = await father({ personId: pierre })
    const luc = await father({ proposalId: marc }, 'Luc')
    expect((await refuse(id, [marc], 'C’est un homonyme.')).status).toBe(200)
    expect(await views(id)).toMatchObject([{ id: luc, problem: 'Elle s’appuie sur « Marc Témoin, père de Pierre Témoin », qui est refusée.' }])
    expect((await accept(id, await views(id))).status).toBe(400)
    const [refusedOne, waiting] = (await ask('list_proposals', { treeId: id, sessionId })).value.sessions[0].proposals
    expect(refusedOne).toMatchObject({ state: 'refused', refusal: 'C’est un homonyme.' })
    expect(waiting.problem).toBe(`Elle s’appuie sur la proposition ${marc}, qui est refusée.`)
    expect((await refuse(id, [marc])).status).toBe(409)
    expect(await views(id, 'decided')).toMatchObject([{ id: marc, refusal: 'C’est un homonyme.' }])

    expect((await server.call('POST', `/trees/${id}/proposals/${marc}/reopen`)).status).toBe(200)
    expect((await accept(id, await views(id))).status).toBe(200)
    expect((await server.call('POST', `/trees/${id}/proposals/${marc}/reopen`)).status).toBe(409)
  })

  it('tout ou rien : deux propositions qui se contredisent ne passent pas ensemble', async () => {
    await propose('propose_event', { person: { personId: jean }, event: 'DEAT', date: '1870' })
    await propose('propose_event', { person: { personId: jean }, event: 'DEAT', date: '1880' })
    const before = official(id)
    expect((await accept(id, await views(id))).body.error).toContain('une par une')
    expect(official(id)).toEqual(before)
    expect(await views(id)).toHaveLength(2)
  })

  it('Claude corrige et retire ce qu’il a proposé, tant que rien n’est tranché', async () => {
    const marc = await father({ personId: pierre })
    const luc = await father({ proposalId: marc }, 'Luc')
    expect(await father({ personId: pierre }, 'Marc Antoine', { replaces: marc })).toBe(marc)
    expect((await views(id)).map(({ title }) => title)).toEqual(['Marc Antoine Témoin, père de Pierre Témoin', 'Luc Témoin, père de Marc Témoin'])
    const base = { treeId: id, sessionId, reason: 'a', given: 'X', surname: '', sex: 'M', isDead: true }
    expect((await ask('propose_person', { ...base, relation: { kind: 'parent', of: { proposalId: luc } }, replaces: marc })).text).toContain('elle-même')
    expect((await ask('propose_note', { treeId: id, sessionId, reason: 'a', person: { personId: jean }, text: 'a', replaces: marc })).text).toContain('même sorte')
    await refuse(id, [marc])
    expect((await ask('withdraw_proposal', { treeId: id, proposalId: marc })).isError).toBe(true)
    expect((await ask('propose_person', { ...base, relation: { kind: 'parent', of: { personId: pierre } }, replaces: marc })).text).toContain('plus en attente')
  })

  it('corrige un événement par son eventId, et refuse un doublon', async () => {
    const [birth] = (await ask('get_person', { treeId: id, personId: jean })).value.events
    const input = { treeId: id, sessionId, reason: 'Acte relu', person: { personId: jean } }
    const twice = await ask('propose_event', { ...input, event: 'BIRT', date: '1803' })
    expect(twice).toMatchObject({ isError: true, text: expect.stringContaining(birth.eventId) })
    await propose('propose_event', { person: { personId: jean }, eventId: birth.eventId, place: 'Testigny' })
    await propose('propose_event', { person: { personId: jean }, event: 'BIRT', date: '1803', isOtherVersion: true })
    const [corrected, other] = await views(id)
    expect(corrected).toMatchObject({ title: 'Naissance de Jean Témoin, à corriger', records: [{ lines: [{ before: '12 mars 1802', after: '12 mars 1802, Testigny' }] }] })
    expect((await accept(id, [corrected!])).status).toBe(200)
    expect((await ask('propose_event', { ...input, eventId: birth.eventId, place: 'Ailleurs' })).text).toContain('Relis-la')
    // L'autre version se comparait à la naissance d'avant.
    expect((await views(id))[0]).toMatchObject({ id: other!.id, isStale: true })
    const wedding = { ...input, person: { personId: pierre } }
    await propose('propose_event', { person: { personId: pierre }, event: 'MARR', date: '1800' })
    expect((await ask('propose_event', { ...wedding, event: 'DIV', spouse: { personId: jean } })).text).toContain('pas d’union')
  })

  it('propose de retirer des notes par leur noteId : rien ne part avant la validation, et tout revient', async () => {
    server.close()
    await start(file(
      ...person('I1', 'Jean /Témoin/', '12 MAR 1802'), '2 NOTE Vu au registre', '1 NOTE Périmée', '1 NOTE Utile', '1 SNOTE @N1@', '1 FAMS @F1@', ...person('I2', 'Rose /Fictif/', '1805'), '1 FAMS @F1@',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 NOTE Sur le couple', '1 MARR Y', '2 NOTE Aux bans', '0 @N1@ SNOTE Partagée',
    ))
    ;[jean, pierre] = [await idOf(id, 'jean'), await idOf(id, 'rose')]
    const before = official(id)
    const sheet = (await ask('get_person', { treeId: id, personId: jean })).value
    const [birth, wedding] = ['Naissance', 'Mariage'].map((name) => sheet.events.find(({ event }: { event: string }) => event === name))
    const [old, useful, shared] = sheet.notes
    const notes = [old, shared, birth.notes[0], wedding.notes[0], sheet.aboutUnions[0].notes[0]]
    for (const { noteId } of notes) await propose('propose_note_removal', { personId: jean, noteId })
    const again = await ask('propose_note_removal', { treeId: id, sessionId, reason: 'a', personId: jean, noteId: old.noteId })
    expect(again.value).toMatchObject({ alreadyPending: true })
    expect(again.value).not.toHaveProperty('isHypothesis')
    expect(official(id)).toEqual(before)

    // Le numéro d'une note ne sert que sur sa fiche, et pas pour un événement.
    const input = { treeId: id, sessionId, reason: 'a' }
    for (const wrong of [
      await ask('propose_note_removal', { ...input, personId: pierre, noteId: useful.noteId }), await ask('propose_note_removal', { ...input, personId: jean, noteId: birth.eventId }),
      await ask('propose_note_removal', { ...input, personId: jean, noteId: 'x' }), await ask('propose_event', { ...input, person: { personId: jean }, eventId: useful.noteId, date: '1800' }),
    ]) expect(wrong.text).toContain('Relis-la')

    const waiting = await views(id)
    expect(waiting.map(({ title }) => title)).toEqual([
      'Note sur Jean Témoin, à retirer', 'Note sur Jean Témoin, à retirer', 'Note à retirer : naissance de Jean Témoin', 'Note à retirer : mariage de Jean Témoin et de Rose Fictif', 'Note à retirer : union de Jean Témoin et de Rose Fictif',
    ])
    expect(waiting.map(({ records }) => records.flatMap(({ lines }) => lines))).toEqual([
      [{ label: 'Note', before: 'Périmée' }], [{ label: 'Note', before: 'Partagée' }], [{ label: 'Naissance, note', before: 'Vu au registre' }], [{ label: 'Mariage, note', before: 'Aux bans' }], [{ label: 'Note', before: 'Sur le couple' }],
    ])
    expect(waiting.every(({ isCorrectable, isStale, problem }) => !isCorrectable && !isStale && problem === '')).toBe(true)

    expect((await accept(id, waiting)).status).toBe(200)
    const left = (await ask('get_person', { treeId: id, personId: jean }))
    expect(left.value.notes.map(({ text }: { text: string }) => text)).toEqual(['Utile'])
    expect(left.text).not.toMatch(/Périmée|Partagée|Vu au|Aux bans|Sur le couple/)
    expect(JSON.stringify(official(id).records)).not.toContain('Partagée')
    expect((await ask('propose_note_removal', { ...input, personId: jean, noteId: old.noteId })).text).toContain('Relis-la')

    const { changes } = await server.history(id)
    expect(changes.flatMap(({ records }) => records.flatMap(({ lines }) => lines.map((one) => one.before)))).toContain('Partagée')
    for (const change of changes) expect((await server.undo(id, change.id)).status).toBe(200)
    expect((await ask('get_person', { treeId: id, personId: jean })).value.notes).toEqual(sheet.notes)
  })

  it('refuse ce qui n’a pas de sens, sans rien garder', async () => {
    const base = { treeId: id, sessionId, reason: 'a' }
    const refusals = await Promise.all([
      ask('propose_note', { ...base, person: { personId: 9999 }, text: 'a' }), ask('propose_note', { ...base, person: { proposalId: 9999 }, text: 'a' }),
      ask('propose_note', { ...base, person: { personId: jean, proposalId: 1 }, text: 'a' }), ask('propose_note', { ...base, person: {}, text: 'a' }),
      ask('propose_note', { ...base, sessionId: 9999, person: { personId: jean }, text: 'a' }), ask('propose_note', { ...base, reason: '', person: { personId: jean }, text: 'a' }),
      ask('propose_note', { ...base, person: { personId: jean }, text: 'a', source: { actId: pierre, confidence: 'proven' } }),
      ask('propose_event', { ...base, person: { personId: jean }, event: 'DEAT', date: 'un jour de pluie' }), ask('propose_event', { ...base, person: { personId: jean } }),
      ask('propose_event', { ...base, person: { personId: jean }, event: 'EVEN', date: '1830' }), ask('propose_source', base),
      ask('propose_name', { ...base, personId: jean, given: 'Jean' }), ask('propose_link', { ...base, person: { personId: jean }, relation: { kind: 'parent', of: { personId: pierre } } }),
      ask('start_session', { treeId: 9999, title: 'a' }),
    ])
    expect(refusals.map(({ isError }) => isError)).toEqual(refusals.map(() => true))
    expect(refusals.some(({ text }) => text.includes('n’a pas pu répondre'))).toBe(false)
    expect(refusals.at(-2)!.text).toBe('Impossible : une personne serait son propre ancêtre.')
    expect(await views(id)).toEqual([])
    for (const body of [{}, { proposals: [] }, { proposals: [{ id: 'a', revision: '' }] }, { proposals: [{ id: 1 }] }]) {
      expect((await server.call('POST', `/trees/${id}/proposals/accept`, body)).status).toBe(400)
    }
    expect((await server.call('POST', `/trees/${id}/proposals/accept`, { proposals: [{ id: 99, revision: 'a' }] })).status).toBe(404)
  })

  it('donne de quoi dessiner une lignée proposée, sans rien changer à l’arbre, à ses chiffres ni à la recherche', async () => {
    const before = official(id)
    const act = await propose('propose_source', { title: 'Mariage fictif' })
    const marc = await father({ personId: pierre }, 'Marc', { source: { proposalId: act, confidence: 'deduced' } })
    const luc = await father({ proposalId: marc }, 'Luc')
    await propose('propose_event', { person: { proposalId: marc }, event: 'DEAT', date: '1799' })
    await propose('propose_event', { person: { personId: jean }, event: 'DEAT', date: '1870' })
    const { version } = await server.tree(id)
    const found = await drafts(id)
    const [marcId, lucId] = [-1000 * marc, -1000 * luc]
    expect(found.version).toBe(version)
    expect(found.people).toEqual([
      { id: marcId, given: 'Marc', surname: 'Témoin', sex: 'M', life: 'vers 1740 – 1799', birth: { date: 'ABT 1740', hasProof: true }, death: { date: '1799', hasProof: true } },
      expect.objectContaining({ id: lucId, given: 'Luc' }),
    ])
    expect(found.families.map(({ partners, children }) => [partners, children])).toEqual([[[marcId], [pierre]], [[lucId], [marcId]]])
    expect(found.families.every((family) => family.id < 0)).toBe(true)
    expect(found.proposals.map(({ title, personIds, adds }) => [title, personIds, adds])).toEqual([
      ['Source : Mariage fictif', [], undefined], ['Marc Témoin, père de Pierre Témoin', [marcId, pierre], marcId], ['Luc Témoin, père de Marc Témoin', [lucId, marcId], lucId],
      ['Décès de Marc Témoin', [marcId], undefined], ['Décès de Jean Témoin', [jean], undefined],
    ])

    expect(official(id)).toEqual(before)
    expect((await server.compact(id)).people.map(({ given }) => given)).toEqual(['Pierre', 'Anne', 'Jean'])
    expect((await server.tree(id)).import?.individuals).toBe(3)
    expect((await ask('search_people', { treeId: id, name: 'Marc' })).value.people).toEqual([])
  })

  it('garde le numéro d’un brouillon quand celui dont il dépend entre dans l’arbre', async () => {
    const marc = await father({ personId: pierre })
    const luc = await father({ proposalId: marc }, 'Luc')
    await accept(id, (await views(id)).slice(0, 1))
    const found = await drafts(id)
    expect(found.version).toBe((await server.tree(id)).version)
    expect(found.people.map((one) => one.id)).toEqual([-1000 * luc])
    expect(found.families).toMatchObject([{ partners: [-1000 * luc], children: [await idOf(id, 'marc')] }])
  })

  it('complète une famille de l’arbre, et relie deux personnes qui y sont', async () => {
    await start(file(...person('I1', 'Jean /Témoin/', '1802'), '1 SEX M', ...person('I2', 'Anne /Fictif/', '1775'), '1 SEX F', ...person('I3', 'Pierre /Témoin/', '1770'), '1 SEX M', '0 @F1@ FAM', '1 WIFE @I2@', '1 CHIL @I1@'))
    ;[jean, pierre] = [await idOf(id, 'jean'), await idOf(id, 'pierre')]
    const anne = await idOf(id, 'anne')
    const link = await propose('propose_link', { person: { personId: pierre }, relation: { kind: 'parent', of: { personId: jean } } })
    const { people, families, proposals } = await drafts(id)
    expect([people, families.length, families[0]!.id > 0]).toEqual([[], 1, true])
    expect(families[0]!.partners.toSorted((a, b) => a - b)).toEqual([anne, pierre].toSorted((a, b) => a - b))
    expect(proposals).toEqual([{ id: link, title: 'Lien : Pierre Témoin, père de Jean Témoin', personIds: [pierre, jean] }])
  })

  it('ne dessine ni une proposition périmée, ni celle qui en contredit une autre, ni ce qui s’appuie dessus', async () => {
    const marc = await father({ personId: pierre })
    const paul = await father({ personId: pierre }, 'Paul')
    const luc = await father({ proposalId: paul }, 'Luc')
    const found = await drafts(id)
    expect(found.people.map(({ given }) => given)).toEqual(['Marc'])
    // Elles restent signalées sur la fiche de Pierre, et dans la file.
    expect(found.proposals).toMatchObject([{ id: marc, adds: -1000 * marc }, { id: paul, personIds: [pierre] }, { id: luc, personIds: [] }])
    await refuse(id, [marc])
    expect((await drafts(id)).people.map(({ given }) => given)).toEqual(['Paul', 'Luc'])
    await server.relate(id, { kind: 'parent', of: pierre, familyId: null, who: { person: { given: 'René', surname: 'Témoin', sex: 'M', birth: { date: '', place: '' }, isDead: true, death: { date: '', place: '' } } }, pedigree: 'birth' })
    expect(await drafts(id)).toMatchObject({ people: [], families: [] })
  })

  it('survit à un réimport, garde les fiches validées, et suit un retour en arrière', async () => {
    const marc = await father({ personId: pierre })
    const luc = await father({ proposalId: marc }, 'Luc')
    await accept(id, (await views(id)).slice(0, 1))
    const made = await idOf(id, 'marc')
    await server.importFile(id, file(...family, '1 MARR', '2 DATE 1800'))
    expect(await server.confirm(id)).toBeNull()
    expect(await idOf(id, 'marc')).toBe(made)
    expect(await views(id)).toMatchObject([{ id: luc, problem: '', isStale: false }])
    await accept(id, await views(id))
    expect(await views(id)).toEqual([])
    expect((await server.goBack(id)).status).toBe(202)
    // La validation de Luc datait d'après l'import : elle est défaite avec lui. Celle de Marc reste.
    expect(await server.people(id, 'luc')).toEqual([])
    expect(await views(id)).toMatchObject([{ id: luc, state: 'pending', problem: '' }])
    expect((await accept(id, await views(id))).status).toBe(200)
  })

  it('n’attend pas dans un autre arbre', async () => {
    const other = await server.createTree('B')
    await server.importFile(other, file(...person('I1', 'Rose /Modèle/', '1780')))
    const marc = await father({ personId: pierre })
    const [seen] = await views(id)
    expect((await accept(other, [seen!])).status).toBe(404)
    expect((await refuse(other, [marc])).status).toBe(409)
    expect(await views(other)).toEqual([])
    const elsewhere = await connect(other)
    const { sessionId: session } = (await elsewhere('start_session', { treeId: other, title: 'a' })).value
    expect((await elsewhere('withdraw_proposal', { treeId: other, proposalId: marc })).isError).toBe(true)
    expect((await elsewhere('propose_person', { treeId: other, sessionId: session, reason: 'a', given: 'A', surname: '', sex: 'M', isDead: true, relation: { kind: 'parent', of: { proposalId: marc } } })).isError).toBe(true)
    expect((await elsewhere('propose_note', { treeId: other, sessionId, reason: 'a', person: { personId: await idOf(other, 'rose') }, text: 'a' })).text).toContain('séance')
  })

  it('ne vise ni ne révèle une personne masquée', async () => {
    server.close()
    await start(livingFamily)
    const [paul, anne, lea, marc] = [await idOf(id, 'paul'), await idOf(id, 'anne'), await idOf(id, 'léa'), await idOf(id, 'marc')]
    const base = { treeId: id, sessionId, reason: 'a' }
    const secret = (await server.acts(id)).acts.find(({ title }) => title.includes('SECRET'))!.id
    const open = (await server.acts(id)).acts.find(({ title }) => title.includes('Vieuxbourg'))!.id
    const refusals = [
      await ask('propose_note', { ...base, person: { personId: lea }, text: 'a' }), await ask('propose_event', { ...base, person: { personId: lea }, event: 'MARR', date: '1980' }),
      await ask('propose_link', { ...base, person: { personId: paul }, relation: { kind: 'sibling', of: { personId: marc } } }),
      await ask('propose_name', { ...base, personId: marc, given: 'A' }),
      await ask('propose_note', { ...base, person: { personId: paul }, text: 'a', source: { actId: secret, confidence: 'proven' } }),
      await ask('propose_source', { ...base, actId: secret, transcription: 'a' }),
      await ask('propose_link', { ...base, person: { personId: anne }, relation: { kind: 'child', of: { personId: paul } } }),
    ]
    expect(refusals.map(({ isError }) => isError)).toEqual(refusals.map(() => true))
    expect(refusals.map(({ text }) => text).join('\n')).not.toMatch(REVEALING)
    await propose('propose_note', { person: { personId: paul }, text: 'a', source: { actId: open, confidence: 'proven' } })
    // Un eventId ne sert que pour ce qui est montré.
    const { events } = (await ask('get_person', { treeId: id, personId: paul })).value
    const wedding = events.find(({ event }: { event: string }) => event === 'Mariage')
    await propose('propose_event', { person: { personId: paul }, eventId: wedding.eventId, date: '1926' })
    expect((await views(id))[1]).toMatchObject({ title: 'Mariage de Paul Témoin et d’Anne Fictif, à corriger', records: [{ lines: [{ after: expect.stringContaining('1926') }] }] })

    // Une note qui parle d'une personne masquée n'a pas de numéro : elle ne peut ni se viser ni se deviner.
    const complete = (await (await connect(id, true, 'Tout voir'))('get_person', { treeId: id, personId: paul })).value.notes as { text: string; noteId: string }[]
    const shownNotes = (await ask('get_person', { treeId: id, personId: paul })).value.notes as { text: string; noteId: string }[]
    expect(shownNotes.map(({ text }) => text)).toEqual(['Il aimait la forêt.', 'Note partagée sur la guerre'])
    for (const { noteId } of complete.filter(({ text }) => !shownNotes.some((one) => one.text === text))) {
      const answer = await ask('propose_note_removal', { ...base, personId: paul, noteId })
      expect(answer.isError).toBe(true)
      expect(answer.text).not.toMatch(REVEALING)
    }

    // Une séance faite en voyant tout le monde reste fermée à une connexion qui ne les voit pas.
    const full = await connect(id, true, 'Complète')
    const { sessionId: wide } = (await full('start_session', { treeId: id, title: 'Sur Léa Témoin' })).value
    const { value } = await full('propose_note', { treeId: id, sessionId: wide, reason: 'a', person: { personId: lea }, text: 'a' })
    const seen = await ask('list_proposals', { treeId: id })
    expect(seen.value.sessions).toHaveLength(1)
    expect(seen.text).not.toMatch(REVEALING)
    expect((await ask('withdraw_proposal', { treeId: id, proposalId: value.proposalId })).isError).toBe(true)
    expect((await full('list_proposals', { treeId: id })).value.sessions).toHaveLength(2)
  })

  it('tait le titre d’une proposition quand la personne devient masquée', async () => {
    server.close()
    await start(file(...person('I1', 'Jean /Témoin/', '1802')))
    const only = await idOf(id, 'jean')
    await propose('propose_note', { person: { personId: only }, text: 'a' })
    expect((await ask('list_proposals', { treeId: id })).text).toContain('Note sur Jean Témoin')
    await server.edit(id, only, { kind: 'delete-event', at: 1 })
    expect((await ask('list_proposals', { treeId: id })).value.sessions[0].proposals).toMatchObject([{ title: 'Proposition sur une personne masquée' }])
    expect((await ask('propose_note', { treeId: id, sessionId, reason: 'a', person: { personId: only }, text: 'a' })).isError).toBe(true)
  })
})

describe('en ligne', () => {
  it('le jeton de Claude n’ouvre pas la validation, un éditeur si', async () => {
    server = await startTestServer({ access })
    const owner = new Browser(server)
    await owner.signIn(ownerProfile)
    const json = async <T>(browser: Browser, method: string, path: string, body?: unknown) => {
      const response = await browser.request(method, `/api${path}`, body)
      return { status: response.status, body: (await response.json().catch(() => undefined)) as T }
    }
    const { id } = (await json<TreeSummary>(owner, 'POST', '/trees', { name: 'Arbre fictif', color: 'teal' })).body
    const first = await json<EditAnswer>(owner, 'POST', `/trees/${id}/start`, { person: { given: 'Jean', surname: 'Témoin', sex: 'M', birth: { date: '1802', place: '' }, isDead: true, death: { date: '', place: '' } } })
    expect(first.status).toBe(200)
    const { token } = (await json<NewClaudeLink>(owner, 'POST', '/claude', { name: 'Essai', trees: [{ treeId: id, seesLiving: true }] })).body
    const { ask } = await connectClaude(server, clients, token, access.publicUrl)
    const { sessionId } = (await ask('start_session', { treeId: id, title: 'a' })).value
    expect((await ask('propose_note', { treeId: id, sessionId, reason: 'a', person: { personId: first.body.personId }, text: 'Une note' })).isError).toBe(false)
    const view = (await json<ProposalList>(owner, 'GET', `/trees/${id}/proposals`)).body.sessions[0]!.proposals[0]!
    const body = { proposals: [{ id: view.id, revision: view.revision }] }
    for (const [path, sent] of [['accept', body], ['refuse', { ids: [view.id] }], [`${view.id}/reopen`, {}]] as const) {
      const response = await server.app.request(`${access.publicUrl}/api/trees/${id}/proposals/${path}`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(sent),
      })
      expect(response.status, path).toBe(401)
    }

    const guest = { sub: 'google-cousine', email: 'cousine@example.com' }
    await owner.request('POST', `/api/trees/${id}/shares`, { email: guest.email, role: 'reader', seesLiving: true })
    const cousin = new Browser(server)
    await cousin.signIn(guest)
    expect((await json(cousin, 'GET', `/trees/${id}/proposals`)).status).toBe(403)
    expect((await json(cousin, 'GET', `/trees/${id}/drafts`)).status).toBe(403)
    expect((await json<TreeSummary>(cousin, 'GET', `/trees/${id}`)).body.proposals).toBe(0)
    const [share] = (await json<{ userId: string }[]>(owner, 'GET', `/trees/${id}/shares`)).body
    await owner.request('PATCH', `/api/trees/${id}/shares/${share!.userId}`, { role: 'editor' })
    expect((await json(cousin, 'POST', `/trees/${id}/proposals/accept`, body)).status).toBe(200)
    expect((await json<TreeHistory>(owner, 'GET', `/trees/${id}/changes`)).body.changes[0]).toMatchObject({ author: 'guest', email: guest.email, isFromClaude: true })
  })
})
