import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LIMITS } from '../../core/research/checks.ts'
import type { AccountInfo } from '../../core/sharing/account.ts'
import type { CompactTree } from '../../core/tree/compact.ts'
import { HIDDEN_NAME } from '../../core/text/names.ts'
import type { PersonDetails } from '../../core/tree/person-details.ts'
import { INVITATION_DAYS, type Share, type ShareRole } from '../../core/sharing/sharing.ts'
import type { GlobalSearchResults, TreeSummary } from '../../core/tree/trees.ts'
import { file, person } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingArchive, livingFamily, REVEALING } from '../../tests/support/living.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { OWNER_ID } from './queries.ts'
import { ensureOwners, forgetExpired } from './writer/accounts.ts'

const DAY = 24 * 3600 * 1000
const guestProfile = { sub: 'google-cousine', email: 'cousine@example.com' }

let server: TestServer
let owner: Browser
beforeEach(async () => {
  server = await startTestServer({ access })
  owner = new Browser(server)
  await owner.signIn(ownerProfile)
})
afterEach(() => {
  vi.unstubAllGlobals()
  server.close()
})

const get = async <T>(one: Browser, path: string) => (await (await one.request('GET', `/api${path}`)).json()) as T
const statusOf = async (one: Browser, method: string, path: string, body?: unknown) => (await one.request(method, `/api${path}`, body)).status
const rows = (table: string) => server.db.$client.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]

async function newTree(name = 'Arbre fictif', content: Uint8Array | string = livingArchive): Promise<number> {
  const { id } = (await (await owner.request('POST', '/api/trees', { name, color: 'teal' })).json()) as TreeSummary
  const response = await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=${encodeURIComponent('Famille SECRET.gdz')}`, {
    method: 'POST',
    headers: { host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: owner.cookie, 'content-type': 'application/octet-stream' },
    body: Buffer.from(content),
  })
  expect(response.status).toBe(202)
  await vi.waitFor(async () => expect((await get<TreeSummary>(owner, `/trees/${id}`)).job).toBeNull(), { timeout: 5000 })
  return id
}
const invite = (treeId: number, role: ShareRole = 'reader', seesLiving = true, email = guestProfile.email, canDownload = false) =>
  owner.request('POST', `/api/trees/${treeId}/shares`, { email, role, seesLiving, canDownload })
const sharesOf = (treeId: number) => get<Share[]>(owner, `/trees/${treeId}/shares`)

async function newGuest(profile = guestProfile): Promise<Browser> {
  const guest = new Browser(server)
  await guest.signIn(profile)
  return guest
}
/** Identifiants des personnes et des images, dans l'ordre du fichier. */
const idsOf = (treeId: number, kind: string) =>
  (server.db.$client.prepare('SELECT id FROM records WHERE tree_id = ? AND kind = ? ORDER BY position').all(treeId, kind) as { id: number }[]).map(({ id }) => id)
const placeOf = (treeId: number) => (server.db.$client.prepare('SELECT place FROM events WHERE tree_id = ? AND place IS NOT NULL ORDER BY record_id LIMIT 1').get(treeId) as { place: string }).place

describe('invitation', () => {
  it('ouvre à l’invité l’arbre partagé, et aucun autre', async () => {
    const [shared, other] = [await newTree('Partagé'), await newTree('Privé')]
    expect((await invite(shared)).status).toBe(201)
    expect((await sharesOf(shared)).map(({ email, state, role, seesLiving }) => ({ email, state, role, seesLiving }))).toEqual([
      { email: guestProfile.email, state: 'pending', role: 'reader', seesLiving: true },
    ])
    const guest = await newGuest()
    expect(await get(guest, '/session')).toEqual({ mode: 'google', isSignedIn: true, isOwner: false })
    const trees = await get<TreeSummary[]>(guest, '/trees')
    expect(trees.map(({ name, access }) => ({ name, access }))).toEqual([{ name: 'Partagé', access: { role: 'reader', seesLiving: true, canDownload: false } }])
    expect((await sharesOf(shared))[0]!.state).toBe('active')
    for (const path of ['', '/compact', `/people/${idsOf(other, 'INDI')[0]}`, `/media/${idsOf(other, 'OBJE')[0]}/0`]) {
      expect(await statusOf(guest, 'GET', `/trees/${other}${path}`)).toBe(404)
    }
    expect((await get<GlobalSearchResults>(guest, '/search?q=paul')).total).toBe(1)
  })

  it('refuse qui n’est pas invité, et une adresse que Google n’a pas vérifiée', async () => {
    await invite(await newTree())
    expect(await (await newGuest({ sub: 'google-9', email: 'inconnu@example.com' })).isSignedIn()).toBe(false)
    const unchecked = new Browser(server)
    await unchecked.signIn({ ...guestProfile, email_verified: false })
    expect(await unchecked.isSignedIn()).toBe(false)
    expect(rows('accounts')).toHaveLength(1)
  })

  it('le premier compte Google relié est le seul : un autre avec la même adresse n’entre pas', async () => {
    await invite(await newTree())
    await newGuest()
    expect(await (await newGuest({ ...guestProfile, sub: 'google-usurpateur' })).isSignedIn()).toBe(false)
  })

  it('ne garde de l’invité que son adresse et son identifiant Google', async () => {
    await invite(await newTree())
    await newGuest()
    expect(rows('users').find(({ email }) => email === guestProfile.email)).toMatchObject({ name: 'Invité', image: null })
    expect(rows('accounts').at(-1)).toMatchObject({ account_id: guestProfile.sub, access_token: null, refresh_token: null, id_token: null })
    expect(rows('sessions').every(({ ip_address }) => ip_address === null)).toBe(true)
  })

  it('refuse une adresse ou un droit non valide, et l’adresse du propriétaire', async () => {
    const id = await newTree()
    const bodies = [
      { email: 'cousine', role: 'reader', seesLiving: true }, { email: 'a@example.com', role: 'owner', seesLiving: true },
      { email: 'a@example.com', role: 'reader' }, { email: 'a@example.com', role: 'reader', seesLiving: 'oui' }, { email: 'a@example.com', role: 'reader', seesLiving: true, canDownload: 'oui' },
      { email: ownerProfile.email.toUpperCase(), role: 'reader', seesLiving: true },
    ]
    for (const body of bodies) expect(await statusOf(owner, 'POST', `/trees/${id}/shares`, body)).toBe(400)
    expect(await sharesOf(id)).toEqual([])
  })

  it('expire si l’invité ne vient jamais, pas s’il est déjà venu', async () => {
    const id = await newTree()
    await invite(id)
    await invite(id, 'reader', true, 'oncle@example.com')
    const guest = await newGuest()
    server.db.$client.prepare('UPDATE shares SET expires_at = ?').run(Date.now() - 1)
    expect((await sharesOf(id)).map(({ state }) => state)).toEqual(['active', 'expired'])
    expect(await (await newGuest({ sub: 'google-oncle', email: 'oncle@example.com' })).isSignedIn()).toBe(false)
    expect(await statusOf(guest, 'GET', `/trees/${id}`)).toBe(200)
    forgetExpired(server.db)
    expect((await sharesOf(id)).map(({ email }) => email)).toEqual([guestProfile.email])
    expect(rows('users').map(({ email }) => email)).toEqual([ownerProfile.email, guestProfile.email])
  })

  it('dure 30 jours, et une nouvelle invitation relance le délai', async () => {
    const id = await newTree()
    await invite(id)
    const [{ expiresAt }] = (await sharesOf(id)) as [Share]
    expect(Math.round((expiresAt - Date.now()) / DAY)).toBe(INVITATION_DAYS)
    server.db.$client.prepare('UPDATE shares SET expires_at = 1').run()
    await invite(id, 'editor', false)
    expect(await sharesOf(id)).toMatchObject([{ state: 'pending', role: 'editor', seesLiving: false }])
  })

  it('retirer l’accès agit aussitôt, sur les appareils déjà connectés', async () => {
    const [first, second] = [await newTree('Un'), await newTree('Deux')]
    await invite(first)
    await invite(second)
    const guest = await newGuest()
    const [{ userId }] = (await sharesOf(first)) as [Share]
    expect(await statusOf(owner, 'DELETE', `/trees/${first}/shares/${userId}`)).toBe(200)
    expect(await statusOf(guest, 'GET', `/trees/${first}/compact`)).toBe(404)
    expect(await statusOf(guest, 'GET', `/trees/${second}/compact`)).toBe(200)
    await owner.request('DELETE', `/api/trees/${second}/shares/${userId}`)
    expect(await statusOf(guest, 'GET', '/trees')).toBe(401)
    expect(rows('users')).toHaveLength(1)
    expect(await (await newGuest()).isSignedIn()).toBe(false)
  })

  it('un changement de droit ou d’affichage agit aussitôt', async () => {
    const id = await newTree()
    await invite(id)
    const guest = await newGuest()
    expect(await (await guest.request('GET', `/api/trees/${id}/compact`)).text()).toMatch(REVEALING)
    const [{ userId }] = (await sharesOf(id)) as [Share]
    expect(await statusOf(owner, 'PATCH', `/trees/${id}/shares/${userId}`, { seesLiving: false })).toBe(200)
    expect(await (await guest.request('GET', `/api/trees/${id}/compact`)).text()).not.toMatch(REVEALING)
    expect((await get<GlobalSearchResults>(guest, '/search?q=tomas')).total).toBe(0)
    expect(await statusOf(owner, 'PATCH', `/trees/${id}/shares/${userId}`, { role: 'owner' })).toBe(400)
    expect(await statusOf(owner, 'PATCH', `/trees/${id}/shares/inconnu`, { role: 'editor' })).toBe(404)
  })

  it('l’invité peut supprimer son accès lui-même, le propriétaire non', async () => {
    const id = await newTree()
    await invite(id, 'editor')
    const guest = await newGuest()
    await guest.request('PUT', `/api/trees/${id}/people/${idsOf(id, 'INDI')[0]}/exemptions/job`)
    expect(await statusOf(guest, 'DELETE', '/account')).toBe(204)
    expect(await guest.isSignedIn()).toBe(false)
    expect(await sharesOf(id)).toEqual([])
    expect(JSON.stringify([rows('users'), rows('accounts')])).not.toContain('cousine')
    expect(await statusOf(owner, 'DELETE', '/account')).toBe(403)
  })

  it('supprimer l’arbre efface les invités qui n’en ont pas d’autre', async () => {
    const id = await newTree()
    await invite(id)
    await owner.request('DELETE', `/api/trees/${id}`)
    expect([rows('shares'), rows('users').length]).toEqual([[], 1])
  })

  it('n’existe pas sans connexion Google', async () => {
    const local = await startTestServer()
    const id = await local.createTree()
    for (const [method, body] of [['GET'], ['POST', { email: 'a@example.com', role: 'reader', seesLiving: true }]] as const) {
      expect((await local.call(method, `/trees/${id}/shares`, body)).status).toBe(409)
    }
    local.close()
  })
})

describe('droits d’un invité', () => {
  /** Ce qu'un invité peut demander. Toute autre route d'arbre lui est refusée, même ajoutée plus tard. */
  const READ = ['GET /trees/:treeId', 'GET /trees/:treeId/compact', 'GET /trees/:treeId/people/:personId', 'GET /trees/:treeId/people/:personId/portrait', 'GET /trees/:treeId/media/:recordId/:position', 'GET /trees/:treeId/links']
  const ACTS = ['GET /trees/:treeId/acts', 'GET /trees/:treeId/acts/:actId']
  const MODIFY = [...ACTS, 'POST /trees/:treeId/acts', 'POST /trees/:treeId/records/:recordId/edits', 'GET /trees/:treeId/checks', 'POST /trees/:treeId/checks', 'PUT /trees/:treeId/checks/limits', 'GET /trees/:treeId/duplicates', 'POST /trees/:treeId/duplicates', 'GET /trees/:treeId/merges/:keptId/:otherId', 'POST /trees/:treeId/merges', 'GET /trees/:treeId/changes', 'POST /trees/:treeId/changes/:changeId/undo', 'POST /trees/:treeId/relatives', 'POST /trees/:treeId/people/:personId/photos', 'POST /trees/:treeId/people/:personId/portrait', 'POST /trees/:treeId/people/:personId/photo-edits', 'GET /trees/:treeId/proposals', 'GET /trees/:treeId/drafts', 'POST /trees/:treeId/proposals/accept', 'POST /trees/:treeId/proposals/refuse', 'POST /trees/:treeId/proposals/:proposalId/reopen', 'GET /trees/:treeId/proposals/:proposalId/files/:rank', 'POST /trees/:treeId/proposals/:proposalId/files']
  const EDIT = [...READ, 'PATCH /trees/:treeId', 'PUT /trees/:treeId/people/:personId/exemptions/:field', 'DELETE /trees/:treeId/people/:personId/exemptions/:field', 'POST /trees/:treeId/exemptions', 'PUT /trees/:treeId/places']

  const PROPOSE = [...ACTS, 'GET /trees/:treeId/proposals', 'GET /trees/:treeId/drafts', 'POST /trees/:treeId/proposals', 'POST /trees/:treeId/proposals/withdraw', 'GET /trees/:treeId/proposals/:proposalId/files/:rank']
  const DOWNLOAD = ['GET /trees/:treeId/export', 'POST /trees/:treeId/export', 'GET /trees/:treeId/export/:exportId', 'POST /trees/:treeId/print']

  it.each([
    ['reader', true, false, [...READ, ...ACTS]], ['reader', false, false, READ], ['editor', true, false, [...EDIT, ...MODIFY]], ['editor', false, false, EDIT],
    ['reader', true, true, [...READ, ...ACTS, ...DOWNLOAD]], ['reader', false, true, [...READ, ...DOWNLOAD]], ['editor', true, true, [...EDIT, ...MODIFY, ...DOWNLOAD]], ['editor', false, true, [...EDIT, ...DOWNLOAD]],
    ['contributor', true, false, [...READ, ...PROPOSE]], ['contributor', false, false, READ], ['contributor', true, true, [...READ, ...PROPOSE, ...DOWNLOAD]],
  ] as const)('%s, personnes vivantes visibles : %s, téléchargement : %s. Chaque route de l’arbre est ouverte ou fermée comme prévu', async (role, seesLiving, canDownload, open) => {
    const id = await newTree()
    await invite(id, role, seesLiving, undefined, canDownload)
    const guest = await newGuest()
    const before = dumpTree(server.db, id)
    const [personId, recordId, actId] = [idsOf(id, 'INDI')[0], idsOf(id, 'OBJE')[0], idsOf(id, 'SOUR')[0]]
    const routes = server.api.routes.filter(({ method, path }) => method !== 'ALL' && path.startsWith('/trees/:treeId'))
    expect(routes.length).toBeGreaterThan(14)
    // Les refus d'abord : aucun ne doit rien changer.
    for (const { method, path } of routes) {
      if ((open as readonly string[]).includes(`${method} ${path}`)) continue
      const url = path.replace(':treeId', String(id)).replace(':personId', String(personId)).replace(/:\w+/g, '1')
      expect([method, path, await statusOf(guest, method, url, method === 'GET' ? undefined : {})]).toEqual([method, path, 403])
    }
    expect(dumpTree(server.db, id)).toEqual(before)
    for (const route of open) {
      const [method = '', path = ''] = route.split(' ')
      // Celles-là demandent une vraie saisie, deux fiches, un portrait ou un fichier joint : elles ont leur test dans history.test.ts, relatives.test.ts, photos.test.ts, proposals.test.ts, contributors.test.ts, guest-export.test.ts et merges.test.ts.
      // Ici, elles ne sont pas interdites.
      if (method === 'POST' || path.endsWith('/portrait') || path.endsWith('/files/:rank') || path.endsWith('/:exportId') || path.endsWith('/:otherId')) {
        expect([route, await statusOf(guest, method, path.replace(':treeId', String(id)).replace(':personId', String(personId)).replace(/:\w+/g, '1'), method === 'POST' ? {} : undefined)]).toEqual([route, expect.toBeOneOf([400, 404, 409])])
        continue
      }
      const url = path.replace(':treeId', String(id)).replace(':personId', String(personId)).replace(':recordId', String(recordId)).replace(':actId', String(actId)).replace(':position', '0').replace(':field', 'job')
      const body = method === 'PATCH' ? { rootId: personId } : path.endsWith('/places') ? { place: placeOf(id), position: [49, 1] } : path.endsWith('/limits') ? DEFAULT_LIMITS : undefined
      expect([route, await statusOf(guest, method, url, body)]).toEqual([route, expect.toBeOneOf([200, 204])])
    }
  })

  it('un éditeur choisit la racine, mais ne renomme pas l’arbre', async () => {
    const id = await newTree()
    await invite(id, 'editor')
    const guest = await newGuest()
    for (const change of [{ name: 'Autre' }, { color: 'teal' }, { status: 'draft' }, { rootId: idsOf(id, 'INDI')[0], name: 'Autre' }]) {
      expect(await statusOf(guest, 'PATCH', `/trees/${id}`, change)).not.toBe(200)
    }
    expect((await get<TreeSummary>(owner, `/trees/${id}`)).name).toBe('Arbre fictif')
  })

  it('un invité ne crée pas d’arbre et ne touche pas aux réglages de l’application', async () => {
    await invite(await newTree())
    const guest = await newGuest()
    expect(await statusOf(guest, 'POST', '/trees', { name: 'Le mien', color: 'teal' })).toBe(403)
    expect(await statusOf(guest, 'PUT', '/account/contact', { name: 'Pirate', email: '' })).toBe(403)
    expect(await get<AccountInfo>(guest, '/account')).toMatchObject({ email: guestProfile.email, authorized: null, contact: null, backup: null })
  })

  it('ne voit pas le nom du fichier importé, qui peut citer quelqu’un', async () => {
    const id = await newTree()
    await invite(id)
    expect((await get<TreeSummary>(await newGuest(), `/trees/${id}`)).import!.fileName).toBe('')
  })

  it('même avec le droit de modifier, ne compare pas un import et ne revient pas en arrière', async () => {
    const id = await newTree()
    await invite(id, 'editor')
    const guest = await newGuest()
    for (const [method, path] of [['GET', 'changes?kind=added'], ['POST', 'answers'], ['POST', 'confirm'], ['POST', 'restore']] as const) {
      expect(await statusOf(guest, method, `/trees/${id}/import/${path}`, method === 'POST' ? {} : undefined), path).toBe(403)
    }
    expect(await get<TreeSummary>(guest, `/trees/${id}`)).toMatchObject({ job: null, previous: null })
  })
})

describe('personnes vivantes masquées', () => {
  let id: number
  let guest: Browser
  beforeEach(async () => {
    id = await newTree()
    await invite(id, 'editor', false)
    guest = await newGuest()
  })

  it('aucune réponse ne laisse passer quoi que ce soit d’elles', async () => {
    const people = idsOf(id, 'INDI')
    await owner.request('PATCH', `/api/trees/${id}`, { rootId: people[2] })
    const paths = [
      '/session', '/account', '/trees', `/trees/${id}`, `/trees/${id}/compact`, ...people.map((one) => `/trees/${id}/people/${one}`),
      ...['paul', 'anne', 'témoin', 'caché', 'léa', 'pupuce', '1950', 'personne vivante', ''].map((q) => `/search?q=${encodeURIComponent(q)}`),
    ]
    // Le même parcours, par le propriétaire, montre que le contrôle cherche bien les bons mots.
    const whole = await Promise.all(paths.map(async (path) => (await owner.request('GET', `/api${path}`)).text()))
    expect(whole.filter((text) => REVEALING.test(text)).length).toBeGreaterThan(8)
    for (const path of paths) {
      const response = await guest.request('GET', `/api${path}`)
      expect([path, response.status, REVEALING.exec(await response.text())]).toEqual([path, 200, null])
    }
    expect((await get<TreeSummary>(guest, `/trees/${id}`)).root).toEqual({ id: people[2], name: HIDDEN_NAME, life: '' })
  })

  it('garde leur place dans l’arbre', async () => {
    const [paul, anne, lea, marc, tomas] = idsOf(id, 'INDI')
    const { people, families } = await get<CompactTree>(guest, `/trees/${id}/compact`)
    expect(people.map(({ id: one, given }) => [one, given])).toEqual([[paul, 'Paul'], [anne, 'Anne'], ...[lea, marc, tomas].map((one) => [one, HIDDEN_NAME])])
    expect(families.map(({ partners, children }) => [partners, children])).toEqual([[[paul, anne], [lea]], [[marc, lea], [tomas]]])
  })

  it('garde ce qui ne concerne que les défunts, et dit qu’il manque des choses', async () => {
    const [paul, anne] = idsOf(id, 'INDI')
    const details = await get<PersonDetails>(guest, `/trees/${id}/people/${paul}`)
    expect(details.isPartial).toBe(true)
    expect(details.about.notes.map(({ text }) => text)).toEqual(['Il aimait la forêt.', 'Note partagée sur la guerre'])
    expect(details.associates).toEqual([])
    expect(details.about.media.map(({ title }) => title)).toEqual(['Portrait 2 de Paul'])
    expect(details.events.map(({ tag, value }) => value ?? tag)).toEqual(['BIRT', 'MARR', 'DEAT', 'menuisier'])
    expect(details.events[0]).toMatchObject({ place: 'Vieuxbourg', citations: [{ title: 'Registre de Vieuxbourg' }], media: [{ title: 'Portrait 1 de Paul' }] })
    const widow = await get<PersonDetails>(guest, `/trees/${id}/people/${anne}`)
    expect(widow.events.find(({ tag }) => tag === 'RESI')?.citations).toMatchObject([{ title: 'Recensement', page: 'vue 3' }])
    expect(widow.events.find(({ tag }) => tag === 'BURI')?.associates).toEqual([])
  })

  it('ne sert que les images des défunts', async () => {
    const statuses = async (one: Browser) => Promise.all(idsOf(id, 'OBJE').map((media) => statusOf(one, 'GET', `/trees/${id}/media/${media}/0`)))
    expect(await statuses(owner)).toEqual([200, 200, 200, 200, 200, 200, 200])
    expect(await statuses(guest)).toEqual([200, 200, 404, 404, 404, 404, 404])
  })

  it('ne se choisissent pas comme racine et ne reçoivent pas de marque', async () => {
    const [paul, , lea] = idsOf(id, 'INDI')
    expect(await statusOf(guest, 'PATCH', `/trees/${id}`, { rootId: lea })).toBe(400)
    expect(await statusOf(guest, 'PUT', `/trees/${id}/people/${lea}/exemptions/job`)).toBe(404)
    expect(await statusOf(guest, 'POST', `/trees/${id}/exemptions`, { field: 'job', isMarked: true, personIds: [paul, lea] })).toBe(404)
    expect(await statusOf(guest, 'PATCH', `/trees/${id}`, { rootId: paul })).toBe(200)
    expect(rows('exemptions')).toEqual([])
  })

  it('leurs lieux ne se devinent pas, même avec une position choisie à la main', async () => {
    const places = async (one: Browser) => (await get<CompactTree>(one, `/trees/${id}/compact`)).places!
    const [shown, all] = [await places(guest), await places(owner)]
    const secret = all.filter((place) => !shown.includes(place))
    expect(secret.length).toBeGreaterThan(0)
    for (const place of all) expect(await statusOf(owner, 'PUT', `/trees/${id}/places`, { place, position: [49, 1] })).toBe(204)
    const tree = await get<CompactTree>(guest, `/trees/${id}/compact`)
    expect(Object.keys(tree.positions!)).toEqual(shown.map((_, rank) => String(rank)))
    for (const place of [...secret, 'Lieu absent']) expect(await statusOf(guest, 'PUT', `/trees/${id}/places`, { place, position: [1, 1] })).toBe(404)
    expect(await statusOf(guest, 'PUT', `/trees/${id}/places`, { place: shown[0], position: null })).toBe(204)
    expect((await get<CompactTree>(guest, `/trees/${id}/compact`)).positions![0]).toBeUndefined()
  })

  it('un nouvel import refait le masquage', async () => {
    const alive = person('I1', 'Paul /Témoin/', '1980')
    await owner.request('PATCH', `/api/trees/${id}`, { rootId: idsOf(id, 'INDI')[1] })
    await get(guest, `/trees/${id}/compact`)
    const other = await newTree('Deux', file(...alive))
    await invite(other, 'reader', false)
    expect((await get<CompactTree>(guest, `/trees/${other}/compact`)).people).toEqual([expect.objectContaining({ isHidden: true })])
    expect((await get<CompactTree>(guest, `/trees/${id}/compact`)).people[0]!.isHidden).toBeUndefined()
    await server.jobs.start({ treeId: other, userId: 'local' } as never, 'a.ged', (await import('node:stream')).Readable.from([Buffer.from(livingFamily)]))
    await vi.waitFor(async () => expect((await get<TreeSummary>(owner, `/trees/${other}`)).job?.state).not.toBe('running'))
    if ((await get<TreeSummary>(owner, `/trees/${other}`)).job) await owner.request('POST', `/api/trees/${other}/import/confirm`, { answers: {} })
    await vi.waitFor(async () => expect((await get<CompactTree>(guest, `/trees/${other}/compact`)).people).toHaveLength(5), { timeout: 5000 })
    expect(await (await guest.request('GET', `/api/trees/${other}/compact`)).text()).not.toMatch(REVEALING)
  })

  it('un invité qui les voit reçoit le même arbre que le propriétaire', async () => {
    await invite(id, 'reader', true)
    expect(await get(guest, `/trees/${id}/compact`)).toEqual(await get(owner, `/trees/${id}/compact`))
    for (const one of idsOf(id, 'INDI')) {
      const { editable, ...shown } = await get<PersonDetails>(owner, `/trees/${id}/people/${one}`)
      expect(editable).toBeDefined()
      // Un lecteur ne reçoit pas de quoi remplir les formulaires.
      const events = shown.events.map(({ at, ...event }) => [at, event] as const)
      expect(events.every(([at]) => at !== undefined)).toBe(true)
      expect(await get(guest, `/trees/${id}/people/${one}`)).toEqual({ ...shown, events: events.map(([, event]) => event) })
    }
  })
})

describe('plusieurs comptes, chacun avec ses arbres', () => {
  const perso = { sub: 'google-perso', email: 'perso@example.com' }
  const both = [ownerProfile.email, perso.email]
  const treesOf = async (one: Browser) => (await get<TreeSummary[]>(one, '/trees')).map(({ name }) => name)
  const createFor = async (one: Browser, name: string) => {
    const response = await one.request('POST', '/api/trees', { name, color: 'teal' })
    expect(response.status).toBe(201)
    return ((await response.json()) as TreeSummary).id
  }
  /** Second compte Google relié au premier, comme une version précédente le permettait. */
  const linkToFirst = () => {
    server.db.$client.prepare(`INSERT INTO accounts (id, account_id, provider_id, user_id, email, created_at, updated_at)
      SELECT 'second', ?, provider_id, user_id, ?, created_at + 1, updated_at FROM accounts WHERE user_id = ?`).run(perso.sub, perso.email, OWNER_ID)
    // Cette version ne connaissait qu'une adresse.
    server.db.$client.prepare(`DELETE FROM settings WHERE key = 'owner-emails'`).run()
  }

  it('le nouveau compte part d’un espace vide, et le premier garde ses arbres', async () => {
    const id = await newTree('Arbre du premier')
    const before = dumpTree(server.db, id)
    expect(await (await newGuest(perso)).isSignedIn()).toBe(false)

    ensureOwners(server.db, both)
    const second = await newGuest(perso)
    expect(await get(second, '/session')).toEqual({ mode: 'google', isSignedIn: true, isOwner: true })
    expect((await get<AccountInfo>(second, '/account')).email).toBe(perso.email)
    expect(await treesOf(second)).toEqual([])
    await createFor(second, 'Arbre du second')
    expect(await treesOf(second)).toEqual(['Arbre du second'])
    // Le premier reste même connecté.
    expect(await treesOf(owner)).toEqual(['Arbre du premier'])
    expect(dumpTree(server.db, id)).toEqual(before)
  })

  it('chaque route d’un arbre est fermée à l’autre compte, dans les deux sens', async () => {
    ensureOwners(server.db, both)
    const second = await newGuest(perso)
    const [first, other] = [await newTree('Tomas du premier'), await createFor(second, 'Tomas du second')]
    const [personId, recordId] = [idsOf(first, 'INDI')[0], idsOf(first, 'OBJE')[0]]
    const before = [dumpTree(server.db, first), dumpTree(server.db, other)]
    const routes = server.api.routes.filter(({ method, path }) => method !== 'ALL' && path.startsWith('/trees/:treeId'))
    expect(routes.length).toBeGreaterThan(14)
    for (const [one, treeId] of [[second, first], [owner, other]] as const) {
      for (const { method, path } of routes) {
        const url = path.replace(':treeId', String(treeId)).replace(':personId', String(personId)).replace(':recordId', String(recordId)).replace(/:\w+/g, '0')
        const response = await one.request(method, `/api${url}`, method === 'GET' || method === 'DELETE' ? undefined : { name: 'Pris', email: 'a@example.com', role: 'reader', seesLiving: true })
        expect([method, path, response.status, await response.text()]).toEqual([method, path, 404, '{"error":"Cet arbre n’existe pas."}'])
      }
    }
    expect([dumpTree(server.db, first), dumpTree(server.db, other)]).toEqual(before)
    expect((await get<GlobalSearchResults>(owner, '/search?q=tomas')).total).toBeGreaterThan(0)
    expect((await get<GlobalSearchResults>(second, '/search?q=tomas')).total).toBe(0)
    const devices = (await get<AccountInfo>(owner, '/account')).devices
    expect(await statusOf(second, 'DELETE', `/account/devices/${devices[0]!.id}`)).toBe(404)
    expect(await owner.isSignedIn()).toBe(true)
  })

  it('l’un peut inviter l’autre, comme n’importe quel invité', async () => {
    ensureOwners(server.db, both)
    const id = await newTree('Partagé')
    await invite(id, 'reader', false, perso.email)
    const second = await newGuest(perso)
    await createFor(second, 'À moi')
    expect(await treesOf(second)).toEqual(['À moi', 'Partagé'])
    expect(await (await second.request('GET', `/api/trees/${id}/compact`)).text()).not.toMatch(REVEALING)
    expect(await statusOf(second, 'PATCH', `/trees/${id}`, { name: 'Pris' })).toBe(403)
    const [{ userId }] = (await sharesOf(id)) as [Share]
    await owner.request('DELETE', `/api/trees/${id}/shares/${userId}`)
    expect(await treesOf(second)).toEqual(['À moi'])
    expect(await statusOf(second, 'DELETE', '/account')).toBe(403)
  })

  it('un invité ajouté à la liste garde ce qu’on partage avec lui, et reçoit son espace', async () => {
    const id = await newTree('Partagé')
    await invite(id, 'reader', true, perso.email)
    const second = await newGuest(perso)
    expect(await statusOf(second, 'POST', '/trees', { name: 'Non', color: 'teal' })).toBe(403)
    ensureOwners(server.db, both)
    await createFor(second, 'À moi')
    expect(await treesOf(second)).toEqual(['À moi', 'Partagé'])
  })

  it('sépare deux comptes déjà reliés : les arbres restent au premier', async () => {
    const id = await newTree('Arbre du premier')
    const before = dumpTree(server.db, id)
    linkToFirst()
    expect(await treesOf(await newGuest(perso))).toEqual(['Arbre du premier'])

    ensureOwners(server.db, [ownerProfile.email])
    expect(await (await newGuest(perso)).isSignedIn()).toBe(false)
    expect(await treesOf(await newGuest(ownerProfile))).toEqual(['Arbre du premier'])
    ensureOwners(server.db, both)
    expect(await treesOf(await newGuest(perso))).toEqual([])
    expect(await treesOf(await newGuest(ownerProfile))).toEqual(['Arbre du premier'])
    expect(dumpTree(server.db, id)).toEqual(before)
  })

  it.each([['avant l’ajout de l’adresse', false], ['en même temps', true]])('rend les arbres au premier compte s’il avait déjà été retiré, %s', async (_name, isTogether) => {
    await newTree('Arbre du premier')
    linkToFirst()
    server.db.$client.prepare('DELETE FROM accounts WHERE email = ?').run(ownerProfile.email)
    server.db.$client.prepare('UPDATE users SET email = ? WHERE id = ?').run(perso.email, OWNER_ID)
    if (!isTogether) ensureOwners(server.db, [ownerProfile.email])
    ensureOwners(server.db, both.toReversed())
    expect(await treesOf(await newGuest(ownerProfile))).toEqual(['Arbre du premier'])
    expect(await treesOf(await newGuest(perso))).toEqual([])
  })

  it('l’ordre des adresses et les redémarrages ne changent rien', async () => {
    await newTree('Arbre du premier')
    ensureOwners(server.db, both.toReversed())
    const second = await newGuest(perso)
    await createFor(second, 'Arbre du second')
    for (const emails of [both, both.toReversed()]) {
      ensureOwners(server.db, emails)
      forgetExpired(server.db)
      expect([await treesOf(owner), await treesOf(second)]).toEqual([['Arbre du premier'], ['Arbre du second']])
    }
  })

  it('une adresse retirée perd l’accès sans perdre ses arbres, dans un sens comme dans l’autre', async () => {
    await newTree('Arbre du premier')
    ensureOwners(server.db, both)
    await createFor(await newGuest(perso), 'Arbre du second')
    for (const [kept, removed, name] of [[ownerProfile, perso, 'Arbre du premier'], [perso, ownerProfile, 'Arbre du second']] as const) {
      ensureOwners(server.db, [kept.email])
      ensureOwners(server.db, [kept.email])
      expect(await (await newGuest(removed)).isSignedIn()).toBe(false)
      expect(await treesOf(await newGuest(kept))).toEqual([name])
      ensureOwners(server.db, both)
    }
    expect(await treesOf(await newGuest(ownerProfile))).toEqual(['Arbre du premier'])
    expect(await treesOf(await newGuest(perso))).toEqual(['Arbre du second'])
  })

  it('le recours : remplacer la seule adresse donne les arbres au nouveau compte', async () => {
    await newTree('Arbre du premier')
    ensureOwners(server.db, ['secours@example.com'])
    expect(await owner.isSignedIn()).toBe(false)
    expect(await (await newGuest(ownerProfile)).isSignedIn()).toBe(false)
    expect(await treesOf(await newGuest({ sub: 'google-secours', email: 'secours@example.com' }))).toEqual(['Arbre du premier'])
  })

  it('ne relie plus un second compte Google', async () => {
    expect(await statusOf(owner, 'POST', '/auth/link-social', { provider: 'google', callbackURL: '/compte' })).toBe(404)
    expect(await statusOf(owner, 'DELETE', '/account/google/1')).toBe(404)
  })
})

describe('comptes autorisés dans l’application', () => {
  const perso = { sub: 'google-perso', email: 'perso@example.com' }
  const authorize = (one: Browser, email: string) => statusOf(one, 'POST', '/account/authorized', { email })
  const withdraw = (one: Browser, email: string) => statusOf(one, 'DELETE', `/account/authorized/${encodeURIComponent(email)}`)
  const authorized = async () => (await get<AccountInfo>(owner, '/account')).authorized
  const treesOf = async (one: Browser) => (await get<TreeSummary[]>(one, '/trees')).map(({ name }) => name)
  const create = (one: Browser, name: string) => statusOf(one, 'POST', '/trees', { name, color: 'teal' })

  it('une adresse ajoutée reçoit un espace vide, et le garde au redémarrage', async () => {
    await newTree('Arbre du premier')
    expect(await authorize(owner, ' Perso@Example.com ')).toBe(201)
    expect(await authorized()).toEqual([{ email: ownerProfile.email, isRemovable: false }, { email: perso.email, isRemovable: true }])
    const second = await newGuest(perso)
    expect(await treesOf(second)).toEqual([])
    expect(await create(second, 'À moi')).toBe(201)
    ensureOwners(server.db, [ownerProfile.email])
    forgetExpired(server.db)
    expect([await treesOf(owner), await treesOf(second)]).toEqual([['Arbre du premier'], ['À moi']])
  })

  it('seul le propriétaire réglé sur le serveur autorise, retire et règle le contact', async () => {
    const id = await newTree()
    await invite(id, 'editor')
    await authorize(owner, perso.email)
    for (const one of [await newGuest(), await newGuest(perso)]) {
      expect(await authorize(one, 'ami@example.com')).toBe(403)
      expect(await withdraw(one, perso.email)).toBe(403)
      expect(await statusOf(one, 'PUT', '/account/contact', { name: 'Pris', email: '' })).toBe(403)
      expect(await get<AccountInfo>(one, '/account')).toMatchObject({ authorized: null, contact: null, backup: null })
    }
    expect(await authorize(new Browser(server), 'ami@example.com')).toBe(401)
    expect(await authorized()).toHaveLength(2)
  })

  it('refuse une adresse non valide ou déjà autorisée, et de retirer celle du serveur', async () => {
    for (const email of ['perso', 'a@example.com,b@example.com', '']) expect(await authorize(owner, email)).toBe(400)
    expect(await authorize(owner, ownerProfile.email)).toBe(409)
    await authorize(owner, perso.email)
    expect(await authorize(owner, perso.email)).toBe(409)
    expect(await withdraw(owner, ownerProfile.email)).toBe(409)
    expect(await withdraw(owner, 'inconnu@example.com')).toBe(409)
    expect(await owner.isSignedIn()).toBe(true)
  })

  it('retirer une adresse ferme ses arbres sans les effacer', async () => {
    await authorize(owner, perso.email)
    const second = await newGuest(perso)
    await create(second, 'À moi')
    expect(await withdraw(owner, perso.email)).toBe(200)
    expect(await second.isSignedIn()).toBe(false)
    expect(await (await newGuest(perso)).isSignedIn()).toBe(false)
    expect(rows('trees')).toHaveLength(1)
    await authorize(owner, perso.email)
    expect(await treesOf(await newGuest(perso))).toEqual(['À moi'])
  })

  it('un compte retiré garde ce qu’on partage avec lui, pas ses propres arbres', async () => {
    const id = await newTree('Partagé')
    await invite(id, 'reader', true, perso.email)
    await authorize(owner, perso.email)
    const second = await newGuest(perso)
    await create(second, 'À moi')
    await withdraw(owner, perso.email)
    expect(await treesOf(second)).toEqual(['Partagé'])
    expect(await create(second, 'Encore')).toBe(403)
    const own = rows('trees').find(({ name }) => name === 'À moi')!.id as number
    expect(await statusOf(second, 'GET', `/trees/${own}`)).toBe(404)
  })

  it('une adresse déjà ajoutée dans Coolify continue de marcher', async () => {
    ensureOwners(server.db, [ownerProfile.email, perso.email])
    const second = await newGuest(perso)
    await create(second, 'À moi')
    expect(await authorize(owner, perso.email)).toBe(409)
    expect(await authorized()).toContainEqual({ email: perso.email, isRemovable: false })
    // Retirée de Coolify, puis autorisée dans l'application : elle retrouve ses arbres.
    ensureOwners(server.db, [ownerProfile.email])
    await authorize(owner, perso.email)
    expect(await treesOf(await newGuest(perso))).toEqual(['À moi'])
  })

  it('régler sur le serveur une adresse ajoutée ici ne lui donne pas les arbres du premier', async () => {
    await newTree('Arbre du premier')
    await authorize(owner, perso.email)
    ensureOwners(server.db, [perso.email])
    expect(await treesOf(await newGuest(perso))).toEqual([])
    ensureOwners(server.db, [ownerProfile.email])
    expect(await treesOf(await newGuest(ownerProfile))).toEqual(['Arbre du premier'])
  })
})

describe('contact public', () => {
  it('est vide au départ, puis montre ce que le propriétaire a écrit', async () => {
    const visitor = new Browser(server)
    expect(await get(visitor, '/contact')).toEqual({ name: '', email: '' })
    expect(await statusOf(owner, 'PUT', '/account/contact', { name: ' Camille Fictif ', email: 'Contact@example.com' })).toBe(204)
    expect(await get(visitor, '/contact')).toEqual({ name: 'Camille Fictif', email: 'contact@example.com' })
    expect(await statusOf(owner, 'PUT', '/account/contact', { name: '', email: 'pas une adresse' })).toBe(400)
    await owner.request('PUT', '/api/account/contact', { name: '', email: '' })
    expect(await get(visitor, '/contact')).toEqual({ name: '', email: '' })
  })
})
