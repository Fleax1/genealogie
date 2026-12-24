import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TreeHistory } from '../../core/edit/changes.ts'
import type { DraftTree } from '../../core/tree/drafts.ts'
import type { PersonDetails } from '../../core/tree/person-details.ts'
import { blankAct } from '../../core/edit/acts.ts'
import { MAX_CONTRIBUTED, type Proposal, type ProposalList, type ProposalView, type SentProposal } from '../../core/proposals/proposals.ts'
import type { Share, ShareRole } from '../../core/sharing/sharing.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { tinyJpeg } from '../../tests/support/family.ts'
import { livingArchive } from '../../tests/support/living.ts'
import { addEvent, addLink, addPerson, eventInput, proposal } from '../../tests/support/proposals.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { storePhoto } from '../photo-files.ts'
import type { TreeScope } from './access.ts'
import { readProposals, readSessionStatuses } from './proposals.ts'
import { OWNER_ID } from './queries.ts'
import { attachToProposal, openSession, saveProposal, withdrawProposals } from './writer/proposals.ts'

/** Des proches proposent, le propriétaire ou un éditeur valide. */

const cousin = { sub: 'google-cousine', email: 'cousine@example.com' }
const uncle = { sub: 'google-oncle', email: 'oncle@example.com' }
const editorProfile = { sub: 'google-tante', email: 'tante@example.com' }

let server: TestServer
let owner: Browser
let guest: Browser
let id: number
let people: number[]

const send = async (one: Browser, method: string, path: string, body?: unknown) => {
  const response = await one.request(method, `/api/trees/${id}${path}`, body)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: response.status, body: (await response.json().catch(() => undefined)) as any }
}
const get = async <T>(one: Browser, path: string) => (await send(one, 'GET', path)).body as T
const invite = async ({ sub, email }: typeof cousin, role: ShareRole = 'contributor') => {
  await send(owner, 'POST', '/shares', { email, role, seesLiving: true, canDownload: false })
  const one = new Browser(server)
  await one.signIn({ sub, email })
  return one
}
const propose = async (one: Browser, what: Proposal, replaces?: number) => {
  const { status, body } = await send(one, 'POST', '/proposals', { proposal: what, ...(replaces !== undefined && { replaces }) })
  expect([status, body.error]).toEqual([replaces === undefined ? 201 : 200, undefined])
  return (body as SentProposal).id
}
const refused = async (one: Browser, what: unknown, replaces?: number) => {
  const { status, body } = await send(one, 'POST', '/proposals', { proposal: what, replaces })
  expect(status).toBe(400)
  return body.error as string
}
const listOf = async (one: Browser, view = 'pending') => (await get<ProposalList>(one, `/proposals?view=${view}`)).sessions
const viewsOf = async (one: Browser, view = 'pending'): Promise<ProposalView[]> => (await listOf(one, view)).flatMap(({ proposals }) => proposals)
const accept = async (one: Browser, ...ids: number[]) => {
  const views = await viewsOf(one)
  return send(one, 'POST', '/proposals/accept', { proposals: ids.map((each) => ({ id: each, revision: views.find((view) => view.id === each)!.revision })) })
}
const job = (value: string) => proposal(addEvent({ id: people[0]! }, eventInput('OCCU', { value })))
const jobsOf = async (one: Browser) => (await get<PersonDetails>(one, `/people/${people[0]}`)).events.flatMap(({ tag, value }) => (tag === 'OCCU' ? [value] : []))
/** Ce qu'une connexion de Claude reçoit : openClaudeTrees dans access.ts. */
const claude = () => ({ treeId: id, userId: OWNER_ID, role: 'reader', seesLiving: true, canDownload: false }) as TreeScope

beforeEach(async () => {
  server = await startTestServer({ access })
  owner = new Browser(server)
  await owner.signIn(ownerProfile)
  id = ((await (await owner.request('POST', '/api/trees', { name: 'Arbre fictif', color: 'teal' })).json()) as TreeSummary).id
  await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=a.gdz`, {
    method: 'POST', headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: owner.cookie, 'content-type': 'application/octet-stream' }, body: Buffer.from(livingArchive),
  })
  await vi.waitFor(async () => expect((await get<TreeSummary>(owner, '')).job).toBeNull(), { timeout: 5000 })
  people = (server.db.$client.prepare(`SELECT id FROM records WHERE tree_id = ? AND kind = 'INDI' ORDER BY position`).all(id) as { id: number }[]).map((one) => one.id)
  guest = await invite(cousin)
})
afterEach(() => {
  vi.unstubAllGlobals()
  server.close()
})

describe('un proche propose', () => {
  it('sans rien changer à l’arbre, et le propriétaire sait de qui cela vient', async () => {
    const [before, version] = [await get(owner, '/compact'), (await get<TreeSummary>(owner, '')).version]
    const one = await propose(guest, job('Meunier'))
    expect([await get(owner, '/compact'), (await get<TreeSummary>(owner, '')).version]).toEqual([before, version])
    expect([(await get<TreeSummary>(owner, '')).proposals, (await get<TreeSummary>(guest, '')).proposals]).toEqual([1, 1])
    const [session] = await listOf(owner)
    expect(session).toMatchObject({ from: 'contributor', email: cousin.email, title: '', linkName: '', proposals: [{ id: one, from: 'contributor', state: 'pending', problem: '' }] })
    expect(session).not.toHaveProperty('isMine')
    const [own] = await listOf(guest)
    expect(own).toMatchObject({ isMine: true, proposals: [{ id: one }] })
    expect(own).not.toHaveProperty('email')
  })

  it('range ensemble ses propositions du jour', async () => {
    await propose(guest, job('Meunier'))
    await propose(guest, job('Tisserand'))
    expect(await listOf(guest)).toHaveLength(1)
    server.db.$client.prepare('UPDATE proposal_sessions SET created_at = created_at - 90000000').run()
    await propose(guest, job('Charron'))
    expect((await listOf(guest)).map(({ proposals }) => proposals.length)).toEqual([1, 2])
  })

  it('reçoit de quoi remplir les formulaires, mais n’écrit aucune fiche', async () => {
    const { editable } = await get<PersonDetails>(guest, `/people/${people[0]}`)
    const before = dumpTree(server.db, id)
    expect((await send(guest, 'POST', `/records/${people[0]}/edits`, { revision: editable![0]!.revision, edit: { kind: 'event', at: null, event: eventInput('OCCU', { value: 'Pris' }) } })).status).toBe(403)
    const one = await propose(guest, job('Meunier'))
    const [view] = await viewsOf(guest)
    expect((await send(guest, 'POST', '/proposals/accept', { proposals: [{ id: one, revision: view!.revision }] })).status).toBe(403)
    expect((await send(guest, 'POST', '/proposals/refuse', { ids: [one] })).status).toBe(403)
    expect(dumpTree(server.db, id)).toMatchObject({ ...before, proposals: [expect.anything()], proposal_sessions: [expect.anything()] })
  })

  it('s’appuie sur ce qu’il a déjà proposé : un père, puis un grand-père', async () => {
    const father = await propose(guest, proposal(addPerson('Marcel', 'M', ['parent', { id: people[0]! }])))
    const grandfather = await propose(guest, proposal(addPerson('Oscar', 'M', ['parent', { proposal: father }])))
    const draft = await get<DraftTree>(guest, '/drafts')
    expect(draft.people.map(({ given }) => given)).toEqual(['Marcel', 'Oscar'])
    expect((await accept(owner, grandfather)).status).toBe(400)
    expect((await accept(owner, father, grandfather)).status).toBe(200)
    expect((await get<DraftTree>(guest, '/drafts')).people).toEqual([])
  })

  it('corrige sa proposition ou la retire, tant qu’elle attend', async () => {
    const one = await propose(guest, job('Meunier'))
    expect(await propose(guest, job('Tisserand'), one)).toBe(one)
    expect((await viewsOf(owner))[0]!.proposal.content).toMatchObject({ event: { value: 'Tisserand' } })
    expect((await send(guest, 'POST', '/proposals/withdraw', { ids: [one] })).status).toBe(200)
    expect(await viewsOf(owner)).toEqual([])
    expect((await send(guest, 'POST', '/proposals/withdraw', { ids: [one] })).status).toBe(409)
    expect(await refused(guest, job('Charron'), one)).toContain('plus en attente')
    expect((await viewsOf(guest, 'decided')).map(({ state }) => state)).toEqual(['withdrawn'])
  })

  it('n’envoie rien de mal formé, et pas plus de propositions que permis', async () => {
    expect(await refused(guest, { content: { kind: 'delete', person: { id: people[0] } } })).toContain('pas valide')
    expect(await refused(guest, proposal(addEvent({ id: 999_999 }, eventInput('OCCU', { value: 'Meunier' }))))).toContain('plus dans l’arbre')
    const one = await propose(guest, job('Meunier'))
    server.db.$client.prepare(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO proposals (tree_id, session_id, content, title, print, state, created_at) SELECT p.tree_id, p.session_id, p.content, p.title, p.print, p.state, p.created_at FROM proposals p, n WHERE p.id = ?`).run(MAX_CONTRIBUTED, one)
    expect(await refused(guest, job('Tisserand'))).toContain(`déjà ${MAX_CONTRIBUTED}`)
    // Les propositions d'un proche ne prennent pas la place d'un autre, ni celle de Claude.
    await propose(await invite(uncle), job('Charron'))
    expect(saveProposal(server.db, claude(), openSession(server.db, claude(), 'Essai', 'Recherche'), job('Charron')).id).toBeGreaterThan(one)
  }, 20_000)
})

describe('chacun ne voit que les siennes', () => {
  it('un proche ne lit ni celles d’un autre, ni celles de Claude, et ne s’appuie pas dessus', async () => {
    const other = await invite(uncle)
    const session = openSession(server.db, claude(), 'Essai', 'Recherche fictive')
    const fromClaude = saveProposal(server.db, claude(), session, proposal(addPerson('Claudius', 'M', ['parent', { id: people[0]! }]))).id
    const fromOther = await propose(other, job('Meunier'))
    expect([await listOf(guest), (await get<TreeSummary>(guest, '')).proposals, (await get<DraftTree>(guest, '/drafts')).proposals]).toEqual([[], 0, []])
    for (const each of [fromClaude, fromOther]) {
      expect(await refused(guest, proposal(addPerson('Oscar', 'M', ['parent', { proposal: each }])))).toContain('n’existe pas')
      expect(await refused(guest, job('Tisserand'), each)).toContain('plus en attente')
      expect((await send(guest, 'POST', '/proposals/withdraw', { ids: [each] })).status).toBe(409)
    }
    expect((await get<TreeSummary>(owner, '')).proposals).toBe(2)
    expect((await listOf(owner)).map(({ from }) => from)).toEqual(['contributor', 'claude'])
  })

  it('un proche n’ouvre pas l’acte que Claude a joint, et ne nomme aucun fichier', async () => {
    const session = openSession(server.db, claude(), 'Essai', 'Recherche fictive')
    const act = { kind: 'act' as const, act: null, fields: { ...blankAct(), title: 'Acte fictif' } }
    const fromClaude = saveProposal(server.db, claude(), session, proposal(act)).id
    const name = await storePhoto(server.dataDir, id, tinyJpeg())
    attachToProposal(server.db, claude(), fromClaude, [name])
    const path = (one: number) => `/api/trees/${id}/proposals/${one}/files/0`
    expect((await owner.request('GET', path(fromClaude))).status).toBe(200)
    expect((await guest.request('GET', path(fromClaude))).status).toBe(404)
    const own = await propose(guest, proposal({ ...act, images: [name] }))
    expect((await guest.request('GET', path(own))).status).toBe(404)
  })

  it('un proche ne propose pas de retirer une note : aucun écran ne l’offre', async () => {
    expect(await refused(guest, proposal({ kind: 'remove-note', person: { id: people[0]! }, isUnion: false, spouse: null, event: null, text: 'Il aimait la forêt.', copy: 0 }))).toContain('pas valide')
  })

  it('Claude ne lit pas celles des proches, ne les remplace pas et ne les retire pas', async () => {
    const one = await propose(guest, proposal(addPerson('Marcel', 'M', ['parent', { id: people[0]! }]), { reason: 'Un secret de famille' }))
    const theirs = (await listOf(guest))[0]!.id
    expect(readSessionStatuses(server.db, claude(), undefined, { limit: 20 })).toEqual([])
    expect(readProposals(server.db, claude()).sessions).toEqual([])
    const own = openSession(server.db, claude(), 'Essai', 'Recherche fictive')
    expect(() => saveProposal(server.db, claude(), theirs, job('Meunier'))).toThrow('séance n’existe pas')
    expect(() => saveProposal(server.db, claude(), own, proposal(addPerson('Oscar', 'M', ['parent', { proposal: one }])))).toThrow('n’existe pas')
    expect(withdrawProposals(server.db, claude(), [one])).toBe(false)
  })

  it('un éditeur valide sans connaître l’adresse du proche, un lecteur ne voit rien', async () => {
    const editor = await invite(editorProfile, 'editor')
    const one = await propose(guest, job('Meunier'))
    expect((await listOf(editor))[0]).not.toHaveProperty('email')
    expect((await accept(editor, one)).status).toBe(200)
    expect(await jobsOf(guest)).toContain('Meunier')
    const history = await get<TreeHistory>(editor, '/changes')
    expect(history.changes[0]).toMatchObject({ author: 'me', proposedBy: {} })
    expect(JSON.stringify(history)).not.toContain(cousin.email)
    expect((await get<TreeHistory>(owner, '/changes')).changes[0]).toMatchObject({ author: 'guest', email: editorProfile.email, proposedBy: { email: cousin.email } })
    const reader = await invite(uncle, 'reader')
    expect([(await send(reader, 'GET', '/proposals')).status, (await get<TreeSummary>(reader, '')).proposals]).toEqual([403, 0])
  })
})

describe('la décision', () => {
  it('garde l’auteur et l’origine, et l’annuler la remet dans la file', async () => {
    const one = await propose(guest, proposal(addPerson('Marcel', 'M', ['parent', { id: people[0]! }])))
    const { body } = await accept(owner, one)
    const { changes } = await get<TreeHistory>(owner, '/changes')
    expect(changes[0]).toMatchObject({ id: body.changeId, author: 'me', proposedBy: { email: cousin.email } })
    expect(changes[0]).not.toHaveProperty('isFromClaude')
    expect(server.db.$client.prepare('SELECT origin, author_id FROM records WHERE id = ?').get(body.personId)).toEqual({ origin: 'manual', author_id: OWNER_ID })
    expect((await viewsOf(guest, 'decided'))[0]).toMatchObject({ id: one, state: 'accepted' })
    await send(owner, 'POST', `/changes/${body.changeId}/undo`)
    expect((await viewsOf(guest)).map((view) => view.id)).toEqual([one])
    expect((await accept(owner, one)).status).toBe(200)
  })

  it('dit au proche pourquoi elle est refusée', async () => {
    const one = await propose(guest, job('Meunier'))
    await send(owner, 'POST', '/proposals/refuse', { ids: [one], reason: 'C’était son frère' })
    expect(await viewsOf(guest, 'decided')).toMatchObject([{ id: one, state: 'refused', refusal: 'C’était son frère' }])
  })

  it('un droit changé agit aussitôt, sans toucher à ce qui attend', async () => {
    await propose(guest, job('Meunier'))
    const [{ userId }] = await get<[Share]>(owner, '/shares')
    await send(owner, 'PATCH', `/shares/${userId}`, { seesLiving: false })
    expect([(await send(guest, 'POST', '/proposals', { proposal: job('Tisserand') })).status, (await send(guest, 'GET', '/proposals')).status]).toEqual([403, 403])
    await send(owner, 'PATCH', `/shares/${userId}`, { seesLiving: true, role: 'reader' })
    expect((await send(guest, 'POST', '/proposals', { proposal: job('Tisserand') })).status).toBe(403)
    expect(await viewsOf(owner)).toHaveLength(1)
  })

  it('reste possible quand le proche n’a plus accès : son adresse, elle, est effacée', async () => {
    const one = await propose(guest, job('Meunier'))
    const [{ userId }] = await get<[Share]>(owner, '/shares')
    await send(owner, 'DELETE', `/shares/${userId}`)
    expect(await guest.isSignedIn()).toBe(false)
    expect((await listOf(owner))[0]).not.toHaveProperty('email')
    expect((await accept(owner, one)).status).toBe(200)
    expect((await get<TreeHistory>(owner, '/changes')).changes[0]!.proposedBy).toEqual({})
    expect(JSON.stringify(server.db.$client.prepare('SELECT * FROM users').all())).not.toContain('cousine')
  })

  it('le propriétaire ne propose pas : il modifie', async () => {
    expect((await send(owner, 'POST', '/proposals', { proposal: job('Meunier') })).status).toBe(409)
    expect((await send(owner, 'POST', '/proposals', { proposal: proposal(addLink({ id: people[0]! }, 'parent', { id: people[1]! })) })).status).toBe(409)
  })
})
