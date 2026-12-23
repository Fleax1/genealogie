import type { Client } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blankCase, type Case, type CaseInput } from '../../core/research/cases.ts'
import { blankReading } from '../../core/research/journal.ts'
import type { ProposalList, ProposalView } from '../../core/proposals/proposals.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { connectClaude } from '../../tests/support/claude.ts'
import { family, file, person, witnesses } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
let id: number
let jean: number
let pierre: number
const clients: Client[] = []
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, file(...witnesses, '0 @S1@ SOUR', '1 TITL Registre fictif'))
  jean = (await server.people(id, 'jean'))[0]!.id
  pierre = (await server.people(id, 'pierre'))[0]!.id
})
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  vi.unstubAllGlobals()
  server.close()
})

const dossier = (more: Partial<CaseInput> = {}): CaseInput => ({ ...blankCase(), question: 'Qui sont les parents de Pierre ?', personIds: [pierre], hypotheses: [{ id: 1, text: 'Venus d’un autre village', personId: null, verdict: 'open' }], ...more })
const url = (caseId?: number, treeId = id) => `/trees/${treeId}/cases${caseId === undefined ? '' : `/${caseId}`}`
const add = async (more: Partial<CaseInput> = {}) => (await server.call('POST', url(), dossier(more))).body.id as number
const read = async (treeId = id) => (await server.call('GET', url(undefined, treeId))).body as Case[]
const put = (one: Case, more: Partial<Case> = {}) => server.call('PUT', url(one.id), { ...one, ...more })
const clue = (more = {}) => ({ id: 1, text: 'Parrain en 1802', reference: '', link: '', actId: null, weights: [{ hypothesisId: 1, side: 'for' as const }], ...more })

describe('dossiers d’énigme', () => {
  it('garde un dossier, le met en pause, le reprend et le supprime', async () => {
    const caseId = await add()
    const [made] = await read()
    expect(made).toEqual({ ...dossier(), id: caseId, revision: 1, updatedAt: expect.any(Number) })
    const paused = await put(made!, { state: 'paused', note: 'Reprendre en 1770', clues: [clue()] })
    expect([paused.status, paused.body]).toEqual([200, [expect.objectContaining({ state: 'paused', note: 'Reprendre en 1770', clues: [clue()], revision: 2 })]])
    expect((await put(paused.body[0], { state: 'open' })).body[0]).toMatchObject({ state: 'open', note: 'Reprendre en 1770', revision: 3 })
    expect((await server.call('DELETE', url(caseId))).body).toEqual([])
    expect((await server.call('DELETE', url(caseId))).status).toBe(404)
    expect((await put(made!)).status).toBe(404)
  })

  it('refuse d’écraser une version plus récente', async () => {
    await add()
    const [made] = await read()
    await put(made!, { note: 'Premier onglet' })
    expect((await put(made!, { note: 'Second onglet' })).status).toBe(409)
    expect((await read())[0]!.note).toBe('Premier onglet')
  })

  it('refuse un dossier incomplet, mal formé, ou qui cite un inconnu', async () => {
    const bad = [{ question: ' ' }, { personIds: [99_999] }, { state: 'autre' }, { hypotheses: [{ id: -3, text: 'Fausse piste de Claude', personId: null, verdict: 'open' }] }, { clues: [clue({ actId: jean })] }, { clues: [clue({ link: 'javascript:alert(1)' })] }]
    for (const more of bad) expect((await server.call('POST', url(), dossier(more as Partial<CaseInput>))).status).toBe(400)
    expect(await read()).toEqual([])
  })

  it('ne se mélange pas avec ceux d’un autre arbre', async () => {
    const other = await server.createTree('Autre')
    await server.importFile(other, file(...family))
    await add()
    const [made] = await read()
    expect(await read(other)).toEqual([])
    expect((await server.call('PUT', url(made!.id, other), made)).status).toBe(404)
    expect((await server.call('DELETE', url(made!.id, other))).status).toBe(404)
    expect((await server.call('POST', url(undefined, other), dossier())).status).toBe(400)
    expect(await read()).toEqual([made])
  })

  it('garde une personne supprimée depuis, et la retrouve à son retour', async () => {
    await add()
    const { body } = await server.relate(id, { kind: 'delete', personId: pierre })
    const [made] = await read()
    expect((await put(made!, { note: 'Relu' })).status).toBe(200)
    expect((await server.undo(id, body.changeId)).status).toBe(200)
    expect((await read())[0]).toMatchObject({ personIds: [pierre], note: 'Relu' })
  })

  it('reste après un réimport et un retour en arrière, et ses personnes sont cherchées dans le nouveau fichier', async () => {
    const anne = (await server.people(id, 'anne'))[0]!.id
    await add({ personIds: [], hypotheses: [{ id: 1, text: '', personId: anne, verdict: 'open' }] })
    const before = await read()
    const job = await server.importFile(id, file(...person('I3', 'Jean /Témoin/', '12 MAR 1802'), ...person('P1', 'Anne /Fictif/', '1775'), ...person('P2', 'Anne /Fictif/', 'ABT 1775')))
    expect(job).toMatchObject({ preview: { questions: [{ person: { id: anne }, isSought: true }] } })
    await server.confirm(id)
    expect(await read()).toEqual(before)
    await server.goBack(id)
    expect(await read()).toEqual(before)
  })

  it('donne les témoins et parrains de tout l’arbre, dans l’arbre ou non', async () => {
    const rose = (await server.people(id, 'rose'))[0]!.id
    const { body } = await server.call('GET', `/trees/${id}/citations`)
    expect(body).toEqual(expect.arrayContaining([
      expect.objectContaining({ hostId: jean, tag: 'BIRT', date: '12 MAR 1802', role: 'Marraine', personId: rose }), expect.objectContaining({ tag: 'MARR', role: 'Témoin', personId: rose }),
    ]))
  })
})

describe('pistes de Claude', () => {
  const connect = async (seesLiving: boolean) => {
    const { token } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId: id, seesLiving }] })).body
    const { ask } = await connectClaude(server, clients, token)
    const { sessionId } = (await ask('start_session', { treeId: id, title: 'Énigme' })).value
    return (tool: string, input: Record<string, unknown> = {}) => ask(tool, { treeId: id, ...(tool.startsWith('propose') && { sessionId, reason: 'Lu dans un registre fictif' }), ...input })
  }
  const pending = async () => ((await server.call('GET', `/trees/${id}/proposals`)).body as ProposalList).sessions.flatMap(({ proposals }) => proposals)
  const accept = (...list: Pick<ProposalView, 'id' | 'revision'>[]) => server.call('POST', `/trees/${id}/proposals/accept`, { proposals: list.map(({ id: one, revision }) => ({ id: one, revision })) })

  it('entrent dans le dossier une fois validées, sans toucher à l’arbre', async () => {
    const caseId = await add()
    const ask = await connect(true)
    const { version } = await server.tree(id)
    const hypothesis = (await ask('propose_hypothesis', { caseId, text: 'Fils de Marc', person: { personId: jean } })).value
    const actId = (server.db.$client.prepare(`SELECT id FROM records WHERE kind = 'SOUR'`).get() as { id: number }).id
    const found = (await ask('propose_clue', { caseId, text: 'Marc signe au mariage', reference: 'Mariages, vue 3', act: { actId }, weights: [{ proposalId: hypothesis.proposalId, side: 'for' }, { hypothesisId: 1, side: 'against' }] })).value
    expect(found).toMatchObject({ needs: [hypothesis.proposalId], title: 'Indice : Marc signe au mariage' })
    expect((await read())[0]).toMatchObject({ clues: [], revision: 1 })

    const [first, second] = await pending()
    expect(first).toMatchObject({ title: 'Hypothèse : Fils de Marc', problem: '', isStale: false, records: [], dossier: { id: caseId, question: dossier().question, personId: jean } })
    expect(second).toMatchObject({ dossier: { weights: [{ text: 'Fils de Marc', side: 'for' }, { text: 'Venus d’un autre village', side: 'against' }] }, source: { actId } })
    expect((await server.call('GET', `/trees/${id}/drafts`)).body.proposals).toEqual([])
    expect((await accept(second!)).status).toBe(400)
    const { status, body } = await accept(first!, second!)
    expect([status, body.changeId]).toEqual([200, null])
    expect((await read())[0]).toMatchObject({
      hypotheses: [{ id: 1 }, { id: -first!.id, text: 'Fils de Marc', personId: jean, verdict: 'open' }],
      clues: [{ id: -second!.id, reference: 'Mariages, vue 3', actId, weights: [{ hypothesisId: -first!.id, side: 'for' }, { hypothesisId: 1, side: 'against' }] }],
    })
    expect((await server.tree(id)).version).toBe(version)
    expect((await server.history(id)).changes).toEqual([])

    // Claude retrouve ce qui a été retenu, et peut s'appuyer dessus.
    const { cases: [seen] } = (await ask('list_cases')).value
    expect(seen).toMatchObject({ caseId, people: [{ name: 'Pierre Témoin' }], hypotheses: [{ hypothesisId: 1, cluesAgainst: [-second!.id] }, { hypothesisId: -first!.id, cluesFor: [-second!.id] }] })
    expect((await ask('list_proposals')).value.sessions[0].proposals[0]).toMatchObject({ state: 'accepted', hypothesisId: -first!.id })
    await ask('propose_clue', { caseId, text: 'Un autre fait', weights: [{ hypothesisId: -first!.id, side: 'against' }] })
    expect((await accept(...await pending())).status).toBe(200)
    // Une proposition validée se modifie ensuite à la main, comme le reste.
    expect((await put((await read())[0]!, { note: 'Suite' })).status).toBe(200)
  })

  it('citent une personne encore proposée', async () => {
    const caseId = await add()
    const ask = await connect(true)
    const marc = (await ask('propose_person', { given: 'Marc', surname: 'Témoin', sex: 'M', isDead: true, relation: { kind: 'parent', of: { personId: pierre } } })).value.proposalId
    const { proposalId } = (await ask('propose_hypothesis', { caseId, text: 'Marc est son père', person: { proposalId: marc } })).value
    // Une hypothèse n'est pas quelqu'un, et une personne n'est pas une source.
    expect((await ask('propose_note', { person: { proposalId }, text: 'Non' })).isError).toBe(true)
    expect((await ask('propose_clue', { caseId, text: 'Non', act: { proposalId: marc } })).isError).toBe(true)
    expect((await accept(...await pending())).status).toBe(200)
    expect((await read())[0]!.hypotheses.at(-1)).toMatchObject({ personId: (await server.people(id, 'marc'))[0]!.id })
  })

  it('se corrigent, se refusent, et partent avec leur dossier', async () => {
    const caseId = await add()
    const ask = await connect(true)
    for (const text of ['Une', 'Deux', 'Trois']) await ask('propose_clue', { caseId, text })
    // La même, demandée deux fois, n'attend qu'une fois.
    expect((await ask('propose_clue', { caseId, text: 'Une' })).value).toMatchObject({ alreadyPending: true })
    const [one, two] = await pending()
    const correction = { ...one!.proposal, content: { ...one!.proposal.content, text: 'Une, relue' } }
    expect((await server.call('POST', `/trees/${id}/proposals/accept`, { proposals: [one], correction })).status).toBe(200)
    expect((await read())[0]!.clues.map(({ text }) => text)).toEqual(['Une, relue'])
    expect((await server.call('POST', `/trees/${id}/proposals/refuse`, { ids: [two!.id], reason: 'Non' })).status).toBe(200)
    await server.call('DELETE', url(caseId))
    expect(await pending()).toEqual([])
    expect(JSON.stringify((await ask('list_proposals')).value)).toContain('Ce dossier a été supprimé.')
    expect((await ask('propose_clue', { caseId, text: 'Quatre' })).isError).toBe(true)
  })

  it('un dossier en pause n’est donné que sur demande, et les registres lus sans note ni cote', async () => {
    const caseId = await add()
    await server.call('POST', `/trees/${id}/readings`, { ...blankReading('2026-12-01'), kinds: ['marriage'], place: 'Testigny', from: 1760, to: 1770, callNumber: 'COTE-PRIVEE', note: 'NOTE-PRIVEE', personIds: [pierre] })
    const ask = await connect(true)
    const { text } = await ask('list_cases')
    expect(JSON.parse(text).cases).toMatchObject([{ caseId, alreadyRead: [{ register: 'Mariages, 1760 à 1770', place: 'Testigny', result: 'Rien trouvé' }] }])
    expect(text).not.toContain('PRIVEE')
    await put((await read())[0]!, { state: 'paused' })
    expect((await ask('list_cases')).value).toEqual({ cases: [], pausedOrSolved: 1 })
    expect((await ask('list_cases', { includeClosed: true })).value.cases).toMatchObject([{ state: 'paused' }])
  })

  it('un dossier qui parle d’une personne masquée ne sort pas', async () => {
    await server.importFile(id, file(...witnesses, ...person('I8', 'Léa /Vivante/', '2001')))
    await server.confirm(id)
    pierre = (await server.people(id, 'pierre'))[0]!.id
    const lea = (await server.people(id, 'léa'))[0]!.id
    const shown = await add()
    const cites = await add({ personIds: [lea] })
    const names = await add({ note: 'Demander à Léa Vivante' })
    const ask = await connect(false)
    const { text, value } = await ask('list_cases')
    expect(value).toMatchObject({ cases: [{ caseId: shown }], withheld: 2 })
    expect(text).not.toMatch(/Vivante|Léa/)
    for (const caseId of [cites, names]) expect((await ask('propose_clue', { caseId, text: 'Essai' })).isError).toBe(true)
    // Un dossier qui nomme quelqu'un plus tard fait taire les titres déjà proposés.
    await ask('propose_clue', { caseId: shown, text: 'Parrain en 1802' })
    await put((await read()).find((one) => one.id === shown)!, { note: 'Voir Léa Vivante' })
    expect((await ask('list_proposals')).value.sessions[0].proposals[0].title).toBe('Proposition sur une personne masquée')
  })
})

describe('des dossiers privés', () => {
  const SECRET = 'DOSSIER-PRIVE'

  it.each(['reader', 'contributor', 'editor'])('un invité « %s » n’en voit rien, pas même une piste de Claude', async (role) => {
    const online = await startTestServer({ access })
    const owner = new Browser(online)
    await owner.signIn(ownerProfile)
    const json = async (one: Browser, method: string, path: string, body?: unknown) => {
      const response = await one.request(method, `/api${path}`, body)
      return { status: response.status, text: await response.text() }
    }
    const tree = JSON.parse((await json(owner, 'POST', '/trees', { name: 'Arbre fictif', color: 'teal' })).text).id as number
    await json(owner, 'POST', `/trees/${tree}/start`, { person: { given: 'Jean', surname: 'Témoin', sex: 'M', birth: { date: '1802', place: '' }, isDead: true, death: { date: '', place: '' } } })
    const made = await json(owner, 'POST', `/trees/${tree}/cases`, { ...blankCase(), question: SECRET })
    expect(made.status).toBe(201)
    await json(owner, 'POST', `/trees/${tree}/shares`, { email: 'cousine@example.com', role, seesLiving: true, canDownload: true })
    // Deux pistes de Claude : une en attente, une refusée.
    const { token } = JSON.parse((await json(owner, 'POST', '/claude', { name: 'Essai', trees: [{ treeId: tree, seesLiving: true }] })).text)
    const { ask } = await connectClaude(online, clients, token)
    const { sessionId } = (await ask('start_session', { treeId: tree, title: 'Séance' })).value
    const { id: caseId } = JSON.parse(made.text)
    const ids: number[] = []
    for (const text of [`${SECRET} un`, `${SECRET} deux`]) ids.push((await ask('propose_clue', { treeId: tree, sessionId, caseId, text, reason: SECRET })).value.proposalId)
    expect((await json(owner, 'POST', `/trees/${tree}/proposals/refuse`, { ids: [ids[1]], reason: '' })).status).toBe(200)
    const listed = JSON.parse((await json(owner, 'GET', `/trees/${tree}/proposals`)).text) as ProposalList
    const [lead] = listed.sessions[0]!.proposals

    const guest = new Browser(online)
    await guest.signIn({ sub: 'google-cousine', email: 'cousine@example.com' })
    for (const [method, path] of [['GET', '/cases'], ['POST', '/cases'], ['PUT', `/cases/${caseId}`], ['DELETE', `/cases/${caseId}`], ['GET', '/citations']] as const) {
      expect((await json(guest, method, `/trees/${tree}${path}`, method === 'GET' ? undefined : { ...blankCase(), question: 'Non', revision: 1 })).status).toBe(403)
    }
    for (const path of ['', '/compact', '/acts', '/proposals', '/proposals?view=decided', '/drafts', '/changes']) {
      const { text } = await json(guest, 'GET', `/trees/${tree}${path}`)
      expect(text).not.toContain(SECRET)
      expect(text).not.toContain('Séance')
    }
    expect((JSON.parse((await json(guest, 'GET', `/trees/${tree}`)).text) as TreeSummary).proposals).toBe(0)
    expect((JSON.parse((await json(owner, 'GET', `/trees/${tree}`)).text) as TreeSummary).proposals).toBe(1)
    // Même en devinant les numéros, rien ne se décide ni ne se propose.
    const attempts = [['accept', { proposals: [{ id: lead!.id, revision: lead!.revision }] }], ['refuse', { ids: [lead!.id], reason: '' }], [`${ids[1]}/reopen`, undefined], ['withdraw', { ids: [lead!.id] }]] as const
    for (const [path, body] of attempts) expect((await json(guest, 'POST', `/trees/${tree}/proposals/${path}`, body)).status).toBeGreaterThanOrEqual(400)
    expect((await json(guest, 'POST', `/trees/${tree}/proposals`, { proposal: lead!.proposal })).status).toBeGreaterThanOrEqual(400)
    expect(JSON.parse((await json(owner, 'GET', `/trees/${tree}/proposals`)).text)).toEqual(listed)
    online.close()
  })
})
