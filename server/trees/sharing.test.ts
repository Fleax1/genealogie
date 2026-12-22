import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountInfo } from '../../core/account.ts'
import type { CompactTree } from '../../core/compact.ts'
import { HIDDEN_NAME } from '../../core/names.ts'
import type { PersonDetails } from '../../core/person-details.ts'
import { INVITATION_DAYS, type Share, type ShareRole } from '../../core/sharing.ts'
import type { GlobalSearchResults, TreeSummary } from '../../core/trees.ts'
import { file, person } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingArchive, livingFamily, REVEALING } from '../../tests/support/living.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { ensureOwner, forgetExpired } from './writer.ts'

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
const invite = (treeId: number, role: ShareRole = 'reader', seesLiving = true, email = guestProfile.email) =>
  owner.request('POST', `/api/trees/${treeId}/shares`, { email, role, seesLiving })
const sharesOf = (treeId: number) => get<Share[]>(owner, `/trees/${treeId}/shares`)

async function newGuest(profile = guestProfile): Promise<Browser> {
  const guest = new Browser(server)
  await guest.signIn(profile)
  return guest
}
/** Identifiants des personnes et des images, dans l'ordre du fichier. */
const idsOf = (treeId: number, kind: string) =>
  (server.db.$client.prepare('SELECT id FROM records WHERE tree_id = ? AND kind = ? ORDER BY position').all(treeId, kind) as { id: number }[]).map(({ id }) => id)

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
    expect(trees.map(({ name, access }) => ({ name, access }))).toEqual([{ name: 'Partagé', access: { role: 'reader', seesLiving: true } }])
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
      { email: 'a@example.com', role: 'reader' }, { email: 'a@example.com', role: 'reader', seesLiving: 'oui' },
      { email: access.ownerEmail.toUpperCase(), role: 'reader', seesLiving: true },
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
    expect(rows('users').map(({ email }) => email)).toEqual([access.ownerEmail, guestProfile.email])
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
  const READ = ['GET /trees/:treeId', 'GET /trees/:treeId/compact', 'GET /trees/:treeId/people/:personId', 'GET /trees/:treeId/media/:recordId/:position']
  const EDIT = [...READ, 'PATCH /trees/:treeId', 'PUT /trees/:treeId/people/:personId/exemptions/:field', 'DELETE /trees/:treeId/people/:personId/exemptions/:field']

  it.each([['reader', READ], ['editor', EDIT]] as const)('%s : chaque route de l’arbre est ouverte ou fermée comme prévu', async (role, open) => {
    const id = await newTree()
    await invite(id, role)
    const guest = await newGuest()
    const before = dumpTree(server.db, id)
    const [personId, recordId] = [idsOf(id, 'INDI')[0], idsOf(id, 'OBJE')[0]]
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
      const url = path.replace(':treeId', String(id)).replace(':personId', String(personId)).replace(':recordId', String(recordId)).replace(':position', '0').replace(':field', 'job')
      expect([route, await statusOf(guest, method, url, method === 'PATCH' ? { rootId: personId } : undefined)]).toEqual([route, expect.toBeOneOf([200, 204])])
    }
  })

  it('un éditeur choisit la racine, mais ne renomme pas l’arbre', async () => {
    const id = await newTree()
    await invite(id, 'editor')
    const guest = await newGuest()
    for (const change of [{ name: 'Autre' }, { color: 'rose' }, { status: 'draft' }, { rootId: idsOf(id, 'INDI')[0], name: 'Autre' }]) {
      expect(await statusOf(guest, 'PATCH', `/trees/${id}`, change)).not.toBe(200)
    }
    expect((await get<TreeSummary>(owner, `/trees/${id}`)).name).toBe('Arbre fictif')
  })

  it('un invité ne crée pas d’arbre et ne touche pas aux réglages de l’application', async () => {
    await invite(await newTree())
    const guest = await newGuest()
    expect(await statusOf(guest, 'POST', '/trees', { name: 'Le mien', color: 'teal' })).toBe(403)
    expect(await statusOf(guest, 'PUT', '/account/contact', { name: 'Pirate', email: '' })).toBe(403)
    expect(await statusOf(guest, 'DELETE', '/account/google/1')).toBe(403)
    expect(await statusOf(guest, 'POST', '/auth/link-social', { provider: 'google', callbackURL: '/compte' })).toBe(403)
    expect(await get<AccountInfo>(guest, '/account')).toMatchObject({ email: guestProfile.email, googleAccounts: [], contact: null, backup: null })
  })

  it('ne voit pas le nom du fichier importé, qui peut citer quelqu’un', async () => {
    const id = await newTree()
    await invite(id)
    expect((await get<TreeSummary>(await newGuest(), `/trees/${id}`)).import!.fileName).toBe('')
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
    expect(await statusOf(guest, 'PATCH', `/trees/${id}`, { rootId: paul })).toBe(200)
    expect(rows('exemptions')).toEqual([])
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
    for (const one of idsOf(id, 'INDI')) expect(await get(guest, `/trees/${id}/people/${one}`)).toEqual(await get(owner, `/trees/${id}/people/${one}`))
  })
})

describe('compte Google du propriétaire', () => {
  const perso = { sub: 'google-perso', email: 'perso@example.com' }
  const googleAccounts = async () => (await get<AccountInfo>(owner, '/account')).googleAccounts

  it('relie un second compte, puis retire l’ancien, sans jamais perdre l’accès', async () => {
    const id = await newTree()
    const old = new Browser(server)
    await old.signIn(ownerProfile)
    const [first] = (await googleAccounts()) as [AccountInfo['googleAccounts'][number]]
    // Le dernier compte ne se retire pas.
    expect(await statusOf(owner, 'DELETE', `/account/google/${first.id}`)).toBe(409)

    expect((await owner.link(perso)).searchParams.get('error')).toBeNull()
    expect((await googleAccounts()).map(({ email }) => email)).toEqual([access.ownerEmail, perso.email])
    expect(await statusOf(await newGuest(perso), 'GET', `/trees/${id}`)).toBe(200)
    expect(await statusOf(await newGuest(ownerProfile), 'GET', `/trees/${id}`)).toBe(200)

    expect(await statusOf(owner, 'DELETE', `/account/google/${first.id}`)).toBe(204)
    expect(await statusOf(owner, 'GET', `/trees/${id}`)).toBe(200)
    expect(await old.isSignedIn()).toBe(false)
    expect(await (await newGuest(ownerProfile)).isSignedIn()).toBe(false)
    expect((await get<AccountInfo>(await newGuest(perso), '/account')).email).toBe(perso.email)
  })

  it('garde le nouveau compte au redémarrage, tant que le réglage du serveur ne change pas', async () => {
    await owner.link(perso)
    const [first] = (await googleAccounts()) as [AccountInfo['googleAccounts'][number]]
    await owner.request('DELETE', `/api/account/google/${first.id}`)
    ensureOwner(server.db, access.ownerEmail)
    expect(await (await newGuest(perso)).isSignedIn()).toBe(true)
    // Le recours : une autre adresse réglée sur le serveur reprend la main.
    ensureOwner(server.db, 'secours@example.com')
    expect(await owner.isSignedIn()).toBe(false)
    expect(await (await newGuest(perso)).isSignedIn()).toBe(false)
    expect(await (await newGuest({ sub: 'google-secours', email: 'secours@example.com' })).isSignedIn()).toBe(true)
  })

  it('refuse le compte d’un invité, et un compte non vérifié', async () => {
    const id = await newTree()
    await invite(id, 'reader', true, perso.email)
    expect((await owner.link(perso)).searchParams.get('error')).toBe('account_in_use')
    await newGuest(perso)
    expect((await owner.link(perso)).searchParams.get('error')).toBeTruthy()
    await owner.link({ sub: 'google-x', email: 'x@example.com', email_verified: false })
    expect(await googleAccounts()).toHaveLength(1)
    const [{ userId }] = (await sharesOf(id)) as [Share]
    await owner.request('DELETE', `/api/trees/${id}/shares/${userId}`)
    await owner.link(perso)
    expect(await googleAccounts()).toHaveLength(2)
  })

  it('n’invite pas un compte déjà relié', async () => {
    await owner.link(perso)
    expect((await invite(await newTree(), 'reader', true, perso.email)).status).toBe(400)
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
