import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blankCase, type Case } from '../../core/research/cases.ts'
import type { NewClaudeLink } from '../../core/proposals/claude-link.ts'
import type { Pair } from '../../core/merge/duplicates.ts'
import { blankReading, type Journal } from '../../core/research/journal.ts'
import type { MergeChoices, MergePreview } from '../../core/merge/merge-people.ts'
import type { ProposalList } from '../../core/proposals/proposals.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { family, file, person, tinyJpeg } from '../../tests/support/family.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'

/** Jean est là deux fois : comme fils de Pierre et Anne, puis comme époux de Lise et père de Marc. */
const twice = [
  ...family.slice(0, -4), '1 OCCU meunier', '1 FAMC @F1@',
  ...person('I4', 'Jean /Témoin/', '12 MAR 1802'), '1 SEX M', '1 DEAT', '2 DATE 1861', '1 FAMS @F2@',
  ...person('I5', 'Lise /Modèle/', '1805'), '1 FAMS @F2@', ...person('I6', 'Marc /Témoin/', '1830'), '1 FAMC @F2@', '1 ASSO @I4@', '2 ROLE GODP',
  ...family.slice(-4), '0 @F2@ FAM', '1 HUSB @I4@', '1 WIFE @I5@', '1 CHIL @I6@',
]

let server: TestServer
let id: number
let pierre: number, jean: number, other: number, lise: number
const clients: Client[] = []
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, file(...twice))
  const all = (await server.compact(id)).people
  ;[pierre, , jean, other, lise] = all.map((one) => one.id) as [number, number, number, number, number]
})
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const client of clients.splice(0)) await client.close()
  server.close()
})

const preview = async (keptId = jean, otherId = other) => (await server.call('GET', `/trees/${id}/merges/${keptId}/${otherId}`)) as { status: number; body: MergePreview & { error?: string } }
const merge = async (keptId = jean, otherId = other, choices: MergeChoices = {}, version?: string) =>
  server.call('POST', `/trees/${id}/merges`, { version: version ?? (await server.tree(id)).version, keptId, otherId, choices })
const distinct = async () => (await server.call('GET', `/trees/${id}/duplicates`)).body.distinct as Pair[]
const setDistinct = (personIds: number[], isDistinct = true, treeId = id) => server.call('POST', `/trees/${treeId}/duplicates`, { personIds, isDistinct })
const count = async () => (await server.compact(id)).people.length
/** Les autres lignes sont recalculées à chaque écriture : leur numéro ne veut rien dire. */
const WITH_ID = new Set(['records', 'individuals', 'readings', 'cases', 'proposals'])
/** Tout l'arbre, sans l'historique ni ce qui change à chaque écriture. L'ordre des lignes ne compte pas. */
const content = () => {
  const [skipped, volatile] = [new Set(['changes', 'change_records', 'trees']), new Set(['revision', 'updated_at', 'position', 'rowid'])]
  const plain = (table: string, row: Record<string, unknown>) =>
    JSON.stringify(Object.entries(row).filter(([column]) => !volatile.has(column) && (column !== 'id' || WITH_ID.has(table))))
  const tables = Object.entries(dumpTree(server.db, id) as Record<string, Record<string, unknown>[]>).filter(([table]) => !skipped.has(table))
  return Object.fromEntries(tables.map(([table, rows]) => [table, rows.map((row) => plain(table, row)).sort()]))
}

describe('réunir deux fiches', () => {
  it('garde la famille des deux côtés, en un seul changement', async () => {
    const { rows } = (await preview()).body
    expect(rows.filter(({ options }) => options)).toEqual([])
    const { status, body } = await merge()
    expect([status, body]).toEqual([200, expect.objectContaining({ personId: jean, changeId: expect.any(Number) })])
    expect(await count()).toBe(5)
    const sheet = JSON.stringify(await server.details(id, jean))
    for (const text of ['meunier', '1861']) expect(sheet).toContain(text)
    const { families } = await server.compact(id)
    expect(families).toEqual([expect.objectContaining({ children: [jean] }), expect.objectContaining({ partners: [jean, lise] })])
    expect((await server.history(id)).changes).toHaveLength(1)
  })

  it('dit dans l’historique quelle fiche a rejoint quelle autre, sans rien montrer du journal', async () => {
    await server.call('POST', `/trees/${id}/readings`, { ...blankReading('2026-12-01'), kinds: ['birth'], place: 'Lieu secret', personIds: [other] })
    await merge()
    const history = await server.history(id)
    expect(history.changes[0]!.records.find(({ fate }) => fate)).toEqual({
      recordId: other, lines: [], personIds: [other], fate: 'merged', into: jean, names: { [other]: 'Jean Témoin', [jean]: 'Jean Témoin' },
    })
    expect(JSON.stringify(history)).not.toMatch(/readings|"merged":\{|secret/)
  })

  it('refuse un choix manquant, une version dépassée, la racine et des proches, sans rien écrire', async () => {
    const before = dumpTree(server.db, id)
    expect((await merge(jean, other, {}, 'vieille')).status).toBe(409)
    await server.call('PATCH', `/trees/${id}`, { rootId: other })
    for (const answer of [await merge(), await preview()]) expect([answer.status, answer.body.error]).toEqual([400, expect.stringContaining('racine')])
    for (const [a, b] of [[jean, pierre], [other, lise], [jean, jean], [jean, 99_999]] as const) expect((await merge(a, b)).status).toBeOneOf([400, 404])
    expect((await server.call('POST', `/trees/${id}/merges`, {})).status).toBe(400)
    expect({ ...dumpTree(server.db, id), trees: [] }).toEqual({ ...before, trees: [] })
    // L'autre sens reste possible.
    expect((await merge(other, jean)).status).toBeOneOf([200, 400])
  })

  it('demande laquelle garder quand les fiches se contredisent', async () => {
    const tree = await server.createTree('Autre')
    await server.importFile(tree, file(...person('I1', 'Jean /Témoin/', '1802'), ...person('I2', 'Jean /Témoin/', '1804')))
    const [a, b] = (await server.compact(tree)).people.map((one) => one.id) as [number, number]
    const { body } = await server.call('GET', `/trees/${tree}/merges/${a}/${b}`)
    expect(body.rows.find((row: { key: string }) => row.key === 'BIRT')).toMatchObject({ kept: ['1802'], other: ['1804'], options: ['kept', 'other', 'both'] })
    const send = (choices: MergeChoices) => server.call('POST', `/trees/${tree}/merges`, { version: body.version, keptId: a, otherId: b, choices })
    expect(await send({})).toMatchObject({ status: 400, body: { error: expect.stringContaining('Choisis') } })
    expect((await send({ BIRT: 'other' })).status).toBe(200)
    expect((await server.people(tree))[0]).toMatchObject({ id: a, life: expect.stringContaining('1804') })
  })

  it('ne touche pas à un autre arbre et ne réunit pas deux arbres', async () => {
    const tree = await server.createTree('Autre')
    await server.importFile(tree, file(...twice))
    const before = dumpTree(server.db, tree)
    const far = (await server.compact(tree)).people[2]!.id
    expect((await merge(jean, far)).status).toBeOneOf([400, 404])
    expect((await setDistinct([jean, far])).status).toBe(404)
    expect((await merge()).status).toBe(200)
    expect(dumpTree(server.db, tree)).toEqual(before)
  })
})

describe('tout ce qui cite la personne suit', () => {
  const url = (path: string) => `/trees/${id}/${path}`
  const readings = async () => ((await server.call('GET', url('readings'))).body as Journal).readings
  const cases = async () => (await server.call('GET', url('cases'))).body as Case[]
  const proposals = async (view = 'pending') => ((await server.call('GET', url(`proposals?view=${view}`))).body as ProposalList).sessions.flatMap((one) => one.proposals)
  const fill = async () => {
    await server.call('POST', url('readings'), { ...blankReading('2026-12-01'), kinds: ['birth'], place: 'Testigny', personIds: [other, jean, lise] })
    await server.call('POST', url('readings'), { ...blankReading('2026-12-02'), kinds: ['death'], place: 'Testigny', personIds: [pierre] })
    await server.call('POST', url('cases'), { ...blankCase(), question: 'Qui est Jean ?', personIds: [other], hypotheses: [{ id: 1, text: 'Le même', personId: other, verdict: 'open' }, { id: 2, text: 'Son père', personId: pierre, verdict: 'open' }] })
    await setDistinct([other, lise])
    await setDistinct([other, jean])
    for (const [rule, personIds] of [['marriage-age', [other, lise]], ['long-life', [other]]] as const) {
      server.db.$client.prepare("INSERT INTO check_exceptions VALUES (?, ?, ?, '0123456789abcdef', 'local', 'manual', 'official', 1)").run(id, rule, JSON.stringify(personIds))
    }
    await server.mark(id, other, 'job')
    const { token } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId: id, seesLiving: true }] })).body as NewClaudeLink
    const { ask } = await connectClaude(server, clients, token)
    const { sessionId } = (await ask('start_session', { treeId: id, title: 'Essai' })).value
    await ask('propose_note', { treeId: id, sessionId, reason: 'Lu', person: { personId: other }, text: 'Parti en 1830.' })
    await ask('propose_person', { treeId: id, sessionId, reason: 'Lu', given: 'Luc', surname: 'Témoin', sex: 'M', isDead: true, relation: { kind: 'child', of: { personId: other } } })
  }
  const cited = () => {
    const tables = content()
    return JSON.stringify(['readings', 'cases', 'proposals', 'check_exceptions', 'duplicate_exceptions', 'exemptions'].map((table) => (tables[table] ?? []).map((row) => JSON.parse(row) as unknown))).replaceAll('\\"', '"')
  }

  it('journal, énigmes, propositions, incohérences, paires écartées et informations ignorées, puis tout revient', async () => {
    await fill()
    const before = content()
    const { body } = await merge()
    expect((await readings()).map(({ personIds }) => personIds)).toEqual([[pierre], [jean, lise]])
    expect(await cases()).toMatchObject([{ personIds: [jean], hypotheses: [{ personId: jean }, { personId: pierre }] }])
    expect(await distinct()).toEqual([[jean, lise]])
    expect((await server.call('GET', url('checks'))).body.exceptions.map((one: { personIds: number[] }) => one.personIds)).toHaveLength(2)
    expect(JSON.stringify(await proposals())).not.toMatch(new RegExp(`"id":${other}\\b`))
    expect(server.db.$client.prepare('SELECT individual_id, field FROM exemptions').all()).toEqual([{ individual_id: jean, field: 'job' }])
    expect(cited()).not.toMatch(new RegExp(`[[,:]${other}[\\],}]`))

    const undone = await server.undo(id, body.changeId)
    expect(undone.status).toBe(200)
    expect(content()).toEqual(before)
    // Annuler l'annulation refait la fusion, références comprises.
    expect((await server.undo(id, undone.body.changeId)).status).toBe(200)
    expect(await count()).toBe(5)
    expect(await distinct()).toEqual([[jean, lise]])
    expect(await cases()).toMatchObject([{ personIds: [jean] }])
  })

  it('un retour garde ce qui a été corrigé depuis la fusion', async () => {
    await fill()
    const { body } = await merge()
    const [, reading] = await readings()
    await server.call('PUT', url(`readings/${reading!.id}`), { ...reading!, personIds: [pierre] })
    const [one] = await cases()
    await server.call('PUT', url(`cases/${one!.id}`), { ...one!, note: 'Relu' })
    await server.undo(id, body.changeId)
    expect((await readings()).map(({ personIds }) => personIds)).toEqual([[pierre], [pierre]])
    expect(await cases()).toMatchObject([{ personIds: [other], note: 'Relu', hypotheses: [{ personId: other }, { personId: pierre }] }])
  })

  it('un écran d’énigme resté ouvert ne remet pas la fiche retirée', async () => {
    await fill()
    const [one] = await cases()
    await merge()
    expect((await server.call('PUT', url(`cases/${one!.id}`), { ...one!, note: 'Vieux' })).status).toBeOneOf([400, 409])
    expect(await cases()).toMatchObject([{ personIds: [jean], note: '' }])
  })

  it('un retour à l’avant-réimport défait aussi une fusion faite depuis', async () => {
    await fill()
    const before = content()
    await server.importFile(id, file(...twice, ...person('I9', 'Rose /Modèle/', '1780')))
    expect(await server.confirm(id)).toBeNull()
    expect((await merge()).status).toBe(200)
    expect((await server.goBack(id)).status).toBeOneOf([200, 202])
    expect(await count()).toBe(6)
    const after = content()
    for (const table of ['readings', 'cases', 'proposals', 'check_exceptions', 'duplicate_exceptions', 'exemptions']) expect([table, after[table]]).toEqual([table, before[table]])
  })
})

describe('après la fusion', () => {
  it('le même fichier réimporté ne recrée pas la fiche retirée', async () => {
    await merge()
    const before = await server.compact(id)
    await server.importFile(id, file(...twice))
    await server.confirm(id)
    expect(await count()).toBe(5)
    expect((await server.compact(id)).people).toEqual(before.people)
  })

  it('l’export ne cite plus la fiche retirée', async () => {
    await merge()
    const { content: bytes } = await server.exportTree(id, 'ged7')
    const text = new TextDecoder().decode(bytes)
    expect(text.match(/^0 @\S+@ INDI/gm)).toHaveLength(5)
    expect(text).not.toContain('@I4@')
  })

  it('garde les photos des deux fiches et leur portrait, et les rend au retour', async () => {
    await server.addPhoto(id, jean, 'Un', tinyJpeg('un'))
    const { body: added } = await server.addPhoto(id, other, 'Deux', tinyJpeg('deux'))
    expect(added.changeId).toBeTypeOf('number')
    const before = content()
    const { status, body } = await merge()
    expect(status).toBe(200)
    expect((await server.details(id, jean)).about.media).toHaveLength(2)
    await server.undo(id, body.changeId)
    expect(content()).toEqual(before)
  })

  it('un changement fait ensuite sur la fiche bloque le retour tant qu’il n’est pas annulé', async () => {
    const { body } = await merge()
    const later = await server.addPhoto(id, jean)
    expect((await server.undo(id, body.changeId)).status).toBe(409)
    expect((await server.undo(id, later.body.changeId!)).status).toBe(200)
    expect((await server.undo(id, body.changeId)).status).toBe(200)
    expect(await count()).toBe(6)
  })
})

describe('deux personnes différentes', () => {
  it('retient la paire, avec son auteur, puis l’oublie', async () => {
    expect(await distinct()).toEqual([])
    expect((await setDistinct([other, jean])).body).toEqual({ distinct: [[jean, other]] })
    await setDistinct([jean, other])
    expect(server.db.$client.prepare('SELECT author_id, origin, status FROM duplicate_exceptions').all()).toEqual([{ author_id: 'local', origin: 'manual', status: 'official' }])
    expect((await setDistinct([jean, other], false)).body).toEqual({ distinct: [] })
    for (const personIds of [[jean], [jean, jean], ['a', 'b']]) expect((await server.call('POST', `/trees/${id}/duplicates`, { personIds, isDistinct: true })).status).toBe(400)
  })

  it('le garde après un réimport', async () => {
    await setDistinct([jean, other])
    await server.importFile(id, file(...twice, ...person('I9', 'Rose /Modèle/', '1780')))
    expect(await server.confirm(id)).toBeNull()
    expect(await distinct()).toEqual([[jean, other]])
  })
})
