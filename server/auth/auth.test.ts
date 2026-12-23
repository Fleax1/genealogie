import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountInfo } from '../../core/sharing/account.ts'
import { fictionalArchive } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'
import { OWNER_ID } from '../trees/queries.ts'
import { ensureOwners } from '../trees/writer/accounts.ts'
import { createTree } from '../trees/writer/trees.ts'
import { createEmergencyLink, EMERGENCY_MINUTES } from './emergency.ts'

let server: TestServer
let browser: Browser
beforeEach(async () => {
  server = await startTestServer({ access })
  browser = new Browser(server)
})
afterEach(() => {
  vi.unstubAllGlobals()
  server.close()
})

const count = (table: string) => (server.db.$client.prepare(`SELECT count(*) AS total FROM ${table}`).get() as { total: number }).total
const tokenOf = (link: string) => new URL(link).hash.slice(1)
const status = async (one: Browser, path = '/api/trees') => (await one.request('GET', path)).status

describe('connexion Google', () => {
  it('ouvre le compte du propriétaire et revient à la page demandée', async () => {
    expect(await browser.isSignedIn()).toBe(false)
    const target = await browser.signIn(ownerProfile)
    expect(target.href).toBe('https://genealogie.example/arbres/1')
    expect(await browser.isSignedIn()).toBe(true)
    expect(await status(browser)).toBe(200)
  })

  it('protège le cookie de session', async () => {
    const response = await browser.request('POST', '/api/auth/emergency', { token: tokenOf(createEmergencyLink(server.db, access.publicUrl)) })
    const cookie = response.headers.getSetCookie().find((line) => line.includes('session_token')) ?? ''
    expect(cookie).toMatch(/^__Secure-/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/Secure/)
    expect(cookie).toMatch(/SameSite=Lax/i)
  })

  it('accepte l’adresse écrite avec des majuscules', async () => {
    await browser.signIn({ ...ownerProfile, email: 'Proprietaire@Example.com' })
    expect(await browser.isSignedIn()).toBe(true)
  })

  it('refuse une autre adresse, sans rien enregistrer', async () => {
    const target = await browser.signIn({ sub: 'google-2', email: 'autre@example.com' })
    expect(target.searchParams.get('error')).toBe('signup_disabled')
    expect(await browser.isSignedIn()).toBe(false)
    expect(await status(browser)).toBe(401)
    expect([count('users'), count('accounts'), count('sessions')]).toEqual([1, 0, 0])
  })

  it('refuse la bonne adresse si Google ne l’a pas vérifiée', async () => {
    await browser.signIn({ ...ownerProfile, email_verified: false })
    expect(await browser.isSignedIn()).toBe(false)
  })

  it('reconnaît le compte par son identifiant, même si son adresse change', async () => {
    await browser.signIn(ownerProfile)
    const later = new Browser(server)
    await later.signIn({ ...ownerProfile, email: 'nouvelle@example.com' })
    expect(await later.isSignedIn()).toBe(true)
  })

  it('refuse un autre compte Google qui porterait la même adresse', async () => {
    await browser.signIn(ownerProfile)
    const other = new Browser(server)
    await other.signIn({ ...ownerProfile, sub: 'google-2' })
    expect(await other.isSignedIn()).toBe(false)
    expect(count('accounts')).toBe(1)
  })

  it('ne garde aucun jeton de Google', async () => {
    await browser.signIn(ownerProfile)
    await new Browser(server).signIn(ownerProfile)
    const rows = server.db.$client.prepare('SELECT account_id, access_token, refresh_token, id_token FROM accounts').all()
    expect(rows).toEqual([{ account_id: 'google-1', access_token: null, refresh_token: null, id_token: null }])
  })

  it('refuse un retour de Google que ce navigateur n’a pas demandé', async () => {
    await browser.signIn(ownerProfile)
    const other = new Browser(server)
    await other.request('GET', '/api/auth/callback/google?code=code-fictif&state=invente')
    expect(await other.isSignedIn()).toBe(false)
  })

  it('ne redirige jamais vers un autre site', async () => {
    const body = { provider: 'google', callbackURL: 'https://pirate.example/', errorCallbackURL: '/' }
    expect((await browser.request('POST', '/api/auth/sign-in/social', body)).status).toBe(403)
  })
})

describe('contrôle d’accès', () => {
  /** Seules ces routes répondent sans connexion. */
  // L'adresse d'envoi d'un fichier de Claude est sa propre clé : files.test.ts vérifie qu'elle ne sert qu'une fois.
  const OPEN = ['/claude-files/:token', '/session', '/contact', '/health/backup', '/auth/sign-in/social', '/auth/callback/google', '/auth/sign-out', '/auth/emergency', '/oauth/register', '/oauth/token']

  it('répond 401 sur chaque route de l’API, images comprises', async () => {
    const treeId = createTree(server.db, OWNER_ID, { name: 'Nom secret', color: 'teal', status: 'active' })
    const routes = server.api.routes.filter(({ method, path }) => method !== 'ALL' && !OPEN.includes(path))
    expect(routes.length).toBeGreaterThan(14)
    expect(routes.map(({ path }) => path)).toContain('/trees/:treeId/media/:recordId/:position')
    for (const { method, path } of routes) {
      const url = `/api${path.replace(':treeId', String(treeId)).replace(/:\w+/g, '1')}`
      const response = await browser.request(method, url)
      expect([method, url, response.status, await response.text()]).toEqual([method, url, 401, '{"error":"Connexion nécessaire."}'])
    }
  })

  it.each(['/api/auth/sign-up/email', '/api/auth/update-user', '/api/auth/list-sessions', '/api/auth/get-session', '/api/auth/error', '/api/auth/ok'])(
    'ne sert pas les routes inutiles de Better Auth : %s',
    async (path) => {
      for (const method of ['GET', 'POST']) expect((await browser.request(method, path, method === 'POST' ? {} : undefined)).status).toBe(401)
      await browser.signIn(ownerProfile)
      for (const method of ['GET', 'POST']) expect((await browser.request(method, path, method === 'POST' ? {} : undefined)).status).toBe(404)
    },
  )

  it('refuse un cookie modifié', async () => {
    await browser.signIn(ownerProfile)
    const cookie = browser.cookie.replace(/(session_token=)./, '$1_')
    expect((await server.app.request('/api/trees', { headers: { cookie } })).status).toBe(401)
  })

  it('refuse une session expirée', async () => {
    await browser.signIn(ownerProfile)
    server.db.$client.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 1000)
    expect(await status(browser)).toBe(401)
  })

  it('refuse une écriture demandée par un autre site', async () => {
    await browser.signIn(ownerProfile)
    const response = await browser.request('POST', '/api/trees', { name: 'Piège', color: 'teal' }, { origin: 'https://pirate.example' })
    expect(response.status).toBe(403)
  })
})

describe('sessions', () => {
  const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1'
  const account = async (one: Browser) => (await (await one.request('GET', '/api/account')).json()) as AccountInfo

  it('liste les appareils sans donner leurs jetons', async () => {
    await browser.signIn(ownerProfile)
    await new Browser(server, phone).signIn(ownerProfile)
    const response = await browser.request('GET', '/api/account')
    const text = await response.text()
    const { email, devices } = JSON.parse(text) as AccountInfo
    expect(email).toBe(ownerProfile.email)
    expect(devices.map(({ label, isCurrent }) => [label, isCurrent]).toSorted()).toEqual([['Chrome sur Windows', true], ['Safari sur iPhone', false]])
    for (const { token } of server.db.$client.prepare('SELECT token FROM sessions').all() as { token: string }[]) expect(text).not.toContain(token)
  })

  it('un appareil déconnecté perd l’accès aussitôt', async () => {
    await browser.signIn(ownerProfile)
    const other = new Browser(server, phone)
    await other.signIn(ownerProfile)
    expect(await status(other)).toBe(200)
    const { id } = (await account(browser)).devices.find(({ isCurrent }) => !isCurrent)!
    expect((await browser.request('DELETE', `/api/account/devices/${id}`)).status).toBe(204)
    expect(await status(other)).toBe(401)
    expect(await status(browser)).toBe(200)
  })

  it('déconnecte tous les autres appareils', async () => {
    const others = [new Browser(server), new Browser(server, phone)]
    for (const one of [browser, ...others]) await one.signIn(ownerProfile)
    await browser.request('DELETE', '/api/account/devices')
    expect(await Promise.all([browser, ...others].map((one) => status(one)))).toEqual([200, 401, 401])
  })

  it('se déconnecter ferme la session sur le serveur', async () => {
    await browser.signIn(ownerProfile)
    const { cookie } = browser
    expect((await browser.request('POST', '/api/auth/sign-out', {})).status).toBe(200)
    expect((await server.app.request('/api/trees', { headers: { cookie } })).status).toBe(401)
    expect(count('sessions')).toBe(0)
  })

  it('changer l’adresse autorisée retire l’accès de l’ancien compte', async () => {
    await browser.signIn(ownerProfile)
    ensureOwners(server.db, [ownerProfile.email])
    expect(await status(browser)).toBe(200)
    ensureOwners(server.db, ['nouvelle@example.com'])
    expect(await status(browser)).toBe(401)
    await browser.signIn(ownerProfile)
    expect(await browser.isSignedIn()).toBe(false)
  })
})

describe('accès de secours', () => {
  const use = (one: Browser, token: string) => one.request('POST', '/api/auth/emergency', { token })

  it('ouvre le compte du propriétaire une seule fois', async () => {
    const token = tokenOf(createEmergencyLink(server.db, access.publicUrl))
    expect((await use(browser, token)).status).toBe(200)
    expect(await status(browser)).toBe(200)
    const second = new Browser(server)
    expect((await use(second, token)).status).toBe(401)
    expect(await second.isSignedIn()).toBe(false)
  })

  it('demandé deux fois au même moment, n’ouvre qu’une session', async () => {
    const token = tokenOf(createEmergencyLink(server.db, access.publicUrl))
    const answers = await Promise.all([use(browser, token), use(new Browser(server), token)])
    expect(answers.map((one) => one.status).toSorted()).toEqual([200, 401])
  })

  it('expire', async () => {
    const link = createEmergencyLink(server.db, access.publicUrl, Date.now() - EMERGENCY_MINUTES * 60_000 - 1)
    expect((await use(browser, tokenOf(link))).status).toBe(401)
  })

  it('un nouveau lien annule le précédent, et un jeton inventé est refusé', async () => {
    const first = tokenOf(createEmergencyLink(server.db, access.publicUrl))
    createEmergencyLink(server.db, access.publicUrl)
    expect((await use(browser, first)).status).toBe(401)
    expect((await use(browser, 'invente')).status).toBe(401)
  })

  it('ne laisse pas le jeton dans la base', () => {
    const token = tokenOf(createEmergencyLink(server.db, access.publicUrl))
    expect(JSON.stringify(server.db.$client.prepare('SELECT * FROM verifications').all())).not.toContain(token)
  })
})

describe('passage de l’ordinateur au serveur', () => {
  it('le propriétaire retrouve ses arbres créés sans connexion', async () => {
    const local = await startTestServer()
    const treeId = await local.createTree('Arbre local')
    await local.importFile(treeId, fictionalArchive(40, 1).archive, 'arbre.gdz')
    local.db.$client.close()
    const online = await startTestServer({ dataDir: local.dataDir, access })
    const one = new Browser(online)
    await one.signIn(ownerProfile)
    const trees = (await (await one.request('GET', '/api/trees')).json()) as { name: string }[]
    expect(trees.map(({ name }) => name)).toEqual(['Arbre local'])
    online.close()
  })
})

describe('mode sans connexion', () => {
  it('ne répond qu’à cet ordinateur', async () => {
    const local = await startTestServer()
    const ask = (url: string, headers = {}) => local.app.request(url, { headers })
    expect((await ask('http://localhost:3000/api/trees')).status).toBe(200)
    expect((await ask('http://127.0.0.1:3000/api/trees')).status).toBe(200)
    expect((await ask('http://genealogie.example/api/trees')).status).toBe(403)
    expect((await ask('http://localhost:3000/api/trees', { 'x-forwarded-for': '203.0.113.7' })).status).toBe(403)
    expect(await (await ask('http://localhost:3000/api/session')).json()).toEqual({ mode: 'local', isSignedIn: true, isOwner: true })
    expect((await ask('http://localhost:3000/api/auth/sign-in/social')).status).toBe(404)
    expect((await ask('http://localhost:3000/api/account')).status).toBe(404)
    local.close()
  })
})
