import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blankAct } from '../../core/edit/acts.ts'
import { blankCase } from '../../core/research/cases.ts'
import { blankReading } from '../../core/research/journal.ts'
import type { ProposalList } from '../../core/proposals/proposals.ts'
import { actEntry } from '../../tests/support/acts.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { family, fictionalArchive, file, person, tinyJpeg, witnesses } from '../../tests/support/family.ts'
import { schemaTables } from '../../tests/support/schema.ts'
import { snapshot, startTestServer, TREE_TABLES, type TestServer } from '../../tests/support/server.ts'
import { runImport } from '../imports/run-import.ts'
import { openTree } from './access.ts'
import { readCompactTree } from './person-queries.ts'
import { readDownloads, readShares } from './queries.ts'
import { Shields } from './shields.ts'
import { changeShare, inviteGuest, recordDownload, removeShare } from './writer/shares.ts'

let server: TestServer
beforeEach(async () => {
  server = await startTestServer()
})
const clients: Client[] = []
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  server.close()
})

describe('étanchéité', () => {
  it('importer, réimporter ou supprimer un arbre laisse l’autre identique', async () => {
    const [a, b] = [await server.createTree('A'), await server.createTree('B')]
    await server.importFile(b, fictionalArchive(300, 2).archive)
    await server.call('PATCH', `/trees/${b}`, { rootId: (await server.people(b))[0]!.id })
    await server.mark(b, (await server.people(b))[0]!.id, 'job')
    expect((await server.locate(b, (await server.compact(b)).places![0]!, [49, 1])).status).toBe(204)
    expect((await server.call('POST', `/trees/${b}/readings`, { ...blankReading('2026-12-01'), kinds: ['birth'], place: 'Testigny', personIds: [(await server.people(b))[0]!.id] })).status).toBe(201)
    expect((await server.call('POST', `/trees/${b}/cases`, { ...blankCase(), question: 'Qui ?', personIds: [(await server.people(b))[0]!.id] })).status).toBe(201)
    const before = snapshot(server, b)
    const isIntact = () => expect(snapshot(server, b)).toEqual(before)

    // Mêmes identifiants GEDCOM que dans l'autre arbre : ils ne doivent pas se mélanger.
    await server.importFile(a, fictionalArchive(300, 2).archive)
    isIntact()
    await server.importFile(a, fictionalArchive(350, 3).archive)
    expect(await server.confirm(a)).toBeNull()
    expect((await server.tree(a)).import?.individuals).toBe(350)
    isIntact()
    await server.call('DELETE', `/trees/${a}`)
    isIntact()

    for (const table of TREE_TABLES) {
      expect(server.db.$client.prepare(`SELECT count(*) AS n FROM ${table} WHERE tree_id = ?`).get(a)).toEqual({ n: 0 })
    }
    expect(existsSync(join(server.dataDir, 'trees', String(a)))).toBe(false)
  })

  it('la base refuse un lien entre deux arbres', async () => {
    const [a, b] = [await server.createTree(), await server.createTree()]
    await server.importFile(a, file(...family))
    const { id } = server.db.$client.prepare(`SELECT id FROM records WHERE kind = 'INDI'`).get() as { id: number }
    expect(() => server.db.$client.prepare('INSERT INTO individuals (tree_id, id) VALUES (?, ?)').run(b, id)).toThrow(/FOREIGN KEY/)
  })

  it('chaque table de données d’arbre est connue des tests et porte un identifiant obligatoire', () => {
    const { withTree, without } = schemaTables()
    expect(withTree.map(({ name }) => name).sort()).toEqual([...TREE_TABLES].sort())
    expect(withTree.every(({ isRequired }) => isRequired)).toBe(true)
    expect(without.sort()).toEqual(['accounts', 'claude_grants', 'claude_tokens', 'sessions', 'settings', 'trees', 'users', 'verifications'])
  })

  it('aucune requête ne touche une table d’arbre sans identifiant d’arbre', async () => {
    const queries: string[] = []
    const { dataDir } = server
    server.db.$client.close()
    server = await startTestServer({ dataDir, logger: { logQuery: (query) => queries.push(query) } })
    // Le ménage du démarrage lit les dossiers de tous les arbres : c'est la seule exception.
    queries.length = 0

    const id = await server.createTree()
    // Sans fil séparé, pour voir aussi les requêtes de l'import.
    for (const folder of ['premier', 'second']) {
      const staged = join(dataDir, 'staging', folder)
      mkdirSync(staged)
      writeFileSync(join(staged, 'source'), file(...witnesses, '1 EVEN', '2 TYPE Fête', '2 PLAC Villefictive', ...person('I7', 'Léa /Témoin/'), '0 @O1@ OBJE', '1 FILE a.jpg', 'une ligne illisible'))
      const request = { dataDir, treeId: id, userId: 'local', folder, fileName: 'a', fileHash: 'a', fileSize: 1, isConfirmed: true, answers: {}, choices: {}, isReturn: false }
      expect(await runImport(server.db, request)).toEqual({ state: 'done' })
      const { id: jean } = (await server.people(id, 'jean'))[0]!
      await server.call('PATCH', `/trees/${id}`, { rootId: jean })
      await server.mark(id, jean, 'job')
      await server.mark(id, jean, 'death')
      await server.mark(id, jean, 'death', false)
    }
    await server.edit(id, (await server.people(id, 'jean'))[0]!.id, { kind: 'delete-event', at: 1 })
    await server.locate(id, 'Villefictive', [49, 1])
    const reading = { ...blankReading('2026-12-01'), kinds: ['birth'], place: 'Testigny' }
    const { id: readingId } = (await server.call('POST', `/trees/${id}/readings`, reading)).body.readings[0]
    expect((await server.call('PUT', `/trees/${id}/readings/${readingId}`, reading)).status).toBe(200)
    expect((await server.call('DELETE', `/trees/${id}/readings/${readingId}`)).status).toBe(200)
    const dossier = { ...blankCase(), question: 'Qui ?' }
    const { id: caseId } = (await server.call('POST', `/trees/${id}/cases`, dossier)).body
    expect((await server.call('PUT', `/trees/${id}/cases/${caseId}`, { ...dossier, revision: 1 })).status).toBe(200)
    expect((await server.call('GET', `/trees/${id}/citations`)).status).toBe(200)
    const [change] = (await server.history(id)).changes
    expect((await server.undo(id, change!.id)).status).toBe(200)
    const [anne, rose] = [(await server.people(id, 'anne'))[0]!.id, (await server.people(id, 'rose'))[0]!.id]
    await server.relate(id, { kind: 'child', of: anne, familyId: null, pedigree: 'birth', who: { person: { given: 'Paul', surname: '', sex: '', birth: { date: '', place: '' }, isDead: false, death: { date: '', place: '' } } } })
    const { body } = await server.relate(id, { kind: 'delete', personId: rose })
    expect((await server.undo(id, body.changeId)).status).toBe(200)
    const act = await server.saveAct(id, actEntry(anne, { tag: 'DEAT', date: '1840' }, { fields: { ...blankAct(), repository: 'Archives fictives' } }), [tinyJpeg()])
    expect(act.status).toBe(200)
    expect((await server.acts(id)).acts).toHaveLength(1)
    expect((await server.act(id, act.body.actId!)).facts).toHaveLength(1)
    expect((await server.undo(id, act.body.changeId!)).status).toBe(200)
    await server.history(id, anne)
    await server.call('GET', '/trees')
    const scope = openTree(server.db, 'local', id)!
    inviteGuest(server.db, scope, 'cousine@example.com', { role: 'reader', seesLiving: false, canDownload: false, branch: null })
    const [guest] = readShares(server.db, scope)
    changeShare(server.db, scope, guest!.userId, { role: 'editor' })
    const shields = new Shields()
    const shared = openTree(server.db, guest!.userId, id)!
    expect(readCompactTree(server.db, shared, shields)!.people.some(({ isHidden }) => isHidden)).toBe(true)
    recordDownload(server.db, shared, { exportId: 'essai', format: 'gdz', isBranch: false })
    expect(readDownloads(server.db, scope)).toMatchObject([{ email: 'cousine@example.com' }])
    removeShare(server.db, scope, guest!.userId)
    await server.report(id)
    const { token } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId: id }] })).body
    const question = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_person', arguments: { treeId: id, personId: anne } } }
    const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
    expect(await (await server.app.request('/api/mcp', { method: 'POST', headers, body: JSON.stringify(question) })).text()).toContain('Anne Fictif')
    const { ask } = await connectClaude(server, clients, token)
    const { sessionId } = (await ask('start_session', { treeId: id, title: 'Parents' })).value
    await ask('summarize_session', { treeId: id, sessionId, summary: 'Cherché' })
    const base = { treeId: id, sessionId, reason: 'Vu', person: { personId: anne } }
    const ids = [(await ask('propose_note', { ...base, text: 'Une' })).value.proposalId, (await ask('propose_note', { ...base, text: 'Deux' })).value.proposalId]
    await ask('propose_note', { ...base, text: 'Trois', replaces: ids[1] })
    const { revision } = ((await server.call('GET', `/trees/${id}/proposals`)).body as ProposalList).sessions[0]!.proposals[0]!
    const accepted = await server.call('POST', `/trees/${id}/proposals/accept`, { proposals: [{ id: ids[0], revision }] })
    expect((await server.undo(id, accepted.body.changeId)).status).toBe(200)
    expect((await server.call('POST', `/trees/${id}/proposals/refuse`, { ids: [ids[1]], reason: 'Non' })).status).toBe(200)
    expect((await server.call('POST', `/trees/${id}/proposals/${ids[1]}/reopen`)).status).toBe(200)
    await ask('withdraw_proposal', { treeId: id, proposalId: ids[1] })
    expect((await ask('list_proposals', { treeId: id })).value.sessions[0].proposals).toHaveLength(2)
    await ask('list_cases', { treeId: id })
    const clue = (await ask('propose_clue', { ...base, person: undefined, caseId, text: 'Parrain' })).value
    const lead = ((await server.call('GET', `/trees/${id}/proposals`)).body as ProposalList).sessions[0]!.proposals.find((one) => one.id === clue.proposalId)!
    expect((await server.call('POST', `/trees/${id}/proposals/accept`, { proposals: [lead] })).status).toBe(200)
    expect((await server.call('DELETE', `/trees/${id}/cases/${caseId}`)).status).toBe(200)
    await server.call('GET', `/trees/${id}/proposals?view=decided`)
    await server.call('GET', `/trees/${id}/drafts`)
    await server.details(id, (await server.people(id, 'rose'))[0]!.id)
    await server.call('GET', '/search?q=jean')
    const { id: media } = server.db.$client.prepare(`SELECT id FROM records WHERE kind = 'OBJE'`).get() as { id: number }
    await server.call('GET', `/trees/${id}/media/${media}/0`)
    const back = { dataDir, treeId: id, userId: 'local', folder: 'retour', fileName: 'a', fileHash: '', fileSize: 0, isConfirmed: true, answers: {}, choices: {}, isReturn: true }
    expect(await runImport(server.db, back)).toEqual({ state: 'done' })
    await server.call('DELETE', `/trees/${id}`)

    // Les accès se lisent par utilisateur, avant de savoir quels arbres lui sont ouverts, et se suppriment avec lui.
    const byUser = queries.filter((query) => /"(shares|claude_token_trees)"/.test(query) && !query.startsWith('insert') && !query.includes('"tree_id" = ?'))
    expect(byUser.filter((query) => !/"shares"\."user_id" = \?|"claude_token_trees"\."token_id" = \?|not exists/.test(query))).toEqual([])
    const touching = queries.filter((query) => !byUser.includes(query)).filter((query) => TREE_TABLES.some((table) => query.includes(`"${table}"`)))
    for (const table of TREE_TABLES) {
      expect(touching.some((query) => query.includes(`"${table}"`)), table).toBe(true)
    }
    expect(touching.filter((query) => !/"tree_id" = \?|^insert into "\w+" \([^)]*"tree_id"/.test(query))).toEqual([])
  })
})
