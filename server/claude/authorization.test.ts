import { createHash, randomBytes } from 'node:crypto'
import { Client, StreamableHTTPClientTransport, UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLAUDE_CALLBACK } from '../../core/proposals/claude-authorization.ts'
import { CLAUDE_ACCESS_MS, CLAUDE_REPLAY_MS, MAX_CLAUDE_LINKS, type ClaudeLink, type NewClaudeLink } from '../../core/proposals/claude-link.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingFamily, REVEALING } from '../../tests/support/living.ts'
import { startTestServer, type TestServer } from '../../tests/support/server.ts'
import { findClaudeLink } from '../trees/access.ts'
import { forgetExpired, forgetSessions } from '../trees/writer/accounts.ts'
import { connect as openAgain } from '../db/database.ts'
import { ClaudeAuthorizations, hashToken } from './authorization.ts'

const SITE = access.publicUrl
const DAY = 24 * 3600 * 1000
const guest = { sub: 'google-cousine', email: 'cousine@example.com' }
let server: TestServer
let owner: Browser
beforeEach(async () => {
  server = await startTestServer({ access })
  owner = new Browser(server)
  await owner.signIn(ownerProfile)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  server.close()
})

const newTree = async (browser = owner) => ((await (await browser.request('POST', '/api/trees', { name: 'Arbre fictif', color: 'teal' })).json()) as TreeSummary).id
const links = async () => (await (await owner.request('GET', '/api/claude')).json()) as ClaudeLink[]
const post = (path: string, body: string, type: string) => server.app.request(`${SITE}/api${path}`, { method: 'POST', headers: { 'content-type': type }, body })
const askToken = async (fields: Record<string, string>, type = 'application/x-www-form-urlencoded') => {
  const response = await post('/oauth/token', new URLSearchParams(fields).toString(), type)
  return { status: response.status, cache: response.headers.get('cache-control'), body: (await response.json()) as Record<string, string> }
}
const door = (token: string) => server.app.request(`${SITE}/api/mcp`, {
  method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
})
const opens = async (token: string) => (await door(token)).status === 200

const VERIFIER = randomBytes(32).toString('base64url')
const challenge = createHash('sha256').update(VERIFIER).digest('base64url')
const query = (change: Record<string, string> = {}) => new URLSearchParams({
  response_type: 'code', client_id: 'claude-ai', redirect_uri: CLAUDE_CALLBACK, code_challenge: challenge, code_challenge_method: 'S256', resource: `${SITE}/api/mcp`, state: 'abc', ...change,
}).toString()
const accept = (treeId: number, change: Record<string, unknown> = {}, browser = owner) =>
  browser.request('POST', '/api/claude/authorization', { query: query(), name: 'claude.ai', trees: [{ treeId }], ...change })
const codeFor = async (treeId: number) => new URL(((await (await accept(treeId)).json()) as { url: string }).url).searchParams.get('code')!
const exchange = (code: string, change: Record<string, string> = {}) =>
  askToken({ grant_type: 'authorization_code', code, client_id: 'claude-ai', redirect_uri: CLAUDE_CALLBACK, code_verifier: VERIFIER, resource: `${SITE}/api/mcp`, ...change })
const renew = (token: string) => askToken({ grant_type: 'refresh_token', refresh_token: token, client_id: 'claude-ai' })
const connect = async (treeId: number) => (await exchange(await codeFor(treeId))).body

/** claude.ai, tel que le SDK officiel le ferait : il découvre tout à partir de la seule adresse de la porte. */
class ClaudeAi implements OAuthClientProvider {
  readonly redirectUrl = CLAUDE_CALLBACK
  readonly clientMetadata = { client_name: 'Claude', redirect_uris: [CLAUDE_CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }
  readonly clientMetadataUrl?: string
  asked: URL | undefined
  known: ReturnType<NonNullable<OAuthClientProvider['clientInformation']>>
  given: ReturnType<OAuthClientProvider['tokens']>
  #verifier = ''
  constructor(document?: string) {
    if (document) this.clientMetadataUrl = document
  }
  state = () => 'état de claude.ai'
  clientInformation = () => this.known
  saveClientInformation = (known: typeof this.known) => void (this.known = known)
  tokens = () => this.given
  saveTokens = (tokens: typeof this.given) => void (this.given = tokens)
  redirectToAuthorization = (url: URL) => void (this.asked = url)
  saveCodeVerifier = (verifier: string) => void (this.#verifier = verifier)
  codeVerifier = () => this.#verifier
  readonly transport = () => new StreamableHTTPClientTransport(new URL(`${SITE}/api/mcp`), {
    authProvider: this, fetch: async (url, init) => server.app.request(String(url), init as RequestInit),
  })
}

describe('connexion depuis claude.ai', () => {
  it.each([['en s’enregistrant', undefined], ['par sa fiche publique', 'https://claude.ai/oauth/fiche-fictive']])('va de la seule adresse aux réponses, %s, sans montrer les vivants', async (_label, document) => {
    const id = await newTree()
    await server.app.request(`${SITE}/api/trees/${id}/import?name=a.ged`, { method: 'POST', headers: { cookie: owner.cookie, 'content-type': 'application/octet-stream' }, body: livingFamily })
    await vi.waitFor(async () => expect(((await (await owner.request('GET', `/api/trees/${id}`)).json()) as TreeSummary).import).toBeTruthy(), 5000)

    const claude = new ClaudeAi(document)
    const first = claude.transport()
    await expect(new Client({ name: 'essai', version: '1' }).connect(first)).rejects.toThrow(UnauthorizedError)
    expect(claude.asked?.pathname).toBe('/claude/autoriser')
    expect(claude.asked?.searchParams.get('client_id')).toBe(document ?? 'claude-ai')

    const response = await accept(id, { query: claude.asked!.search })
    expect(response.status).toBe(200)
    const back = new URL(((await response.json()) as { url: string }).url)
    expect([back.origin + back.pathname, back.searchParams.get('state')]).toEqual([CLAUDE_CALLBACK, 'état de claude.ai'])
    await first.finishAuth(back.searchParams)

    const client = new Client({ name: 'essai', version: '1' })
    await client.connect(claude.transport())
    const ask = async (name: string, input = {}) => ((await client.callTool({ name, arguments: input })).content as { text: string }[])[0]!.text
    expect(JSON.parse(await ask('list_trees')).trees).toMatchObject([{ treeId: id, showsLivingPeople: false }])
    const people = await ask('search_people', { treeId: id })
    expect(people).toContain('Paul Témoin')
    expect(people).not.toMatch(REVEALING)

    // Au bout d'une heure, il renouvelle son accès sans rien demander au propriétaire.
    server.db.$client.prepare(`UPDATE claude_grants SET expires_at = 0 WHERE kind = 'access'`).run()
    const before = await claude.tokens()
    expect(JSON.parse(await ask('list_trees')).trees).toHaveLength(1)
    expect(await claude.tokens()).not.toEqual(before)

    const [link] = await links()
    expect(link).toMatchObject({ name: 'claude.ai', trees: [{ treeId: id, seesLiving: false }] })
    await owner.request('DELETE', `/api/claude/${link!.id}`)
    await expect(ask('list_trees')).rejects.toThrow()
    await client.close()
  })

  it('annonce ses adresses, et rien d’autre', async () => {
    const read = async (path: string) => {
      const response = await server.app.request(`${SITE}/.well-known/${path}`)
      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    }
    const resource = { status: 200, body: { resource: `${SITE}/api/mcp`, authorization_servers: [SITE] } }
    expect(await read('oauth-protected-resource/api/mcp')).toMatchObject(resource)
    expect(await read('oauth-protected-resource')).toMatchObject(resource)
    expect(await read('oauth-authorization-server')).toMatchObject({ status: 200, body: { issuer: SITE, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] } })
    expect((await read('openid-configuration')).status).toBe(404)
    // L'adresse ne vient pas de la demande : un en-tête trafiqué ne change rien.
    const forged = await server.app.request('https://ailleurs.example/.well-known/oauth-authorization-server', { headers: { host: 'ailleurs.example', 'x-forwarded-host': 'ailleurs.example' } })
    expect(await forged.json()).toMatchObject({ issuer: SITE })
  })

  it('n’enregistre que claude.ai, sans rien garder', async () => {
    const register = async (uris: unknown) => (await post('/oauth/register', JSON.stringify({ redirect_uris: uris }), 'application/json')).status
    expect(await register([CLAUDE_CALLBACK])).toBe(201)
    expect([await register(['https://ailleurs.example/']), await register(['http://localhost:3118/callback']), await register(undefined), await register(CLAUDE_CALLBACK)]).toEqual([400, 400, 400, 400])
    const both = await post('/oauth/register', JSON.stringify({ redirect_uris: ['https://ailleurs.example/', CLAUDE_CALLBACK] }), 'application/json')
    expect(await both.json()).toMatchObject({ client_id: 'claude-ai', redirect_uris: [CLAUDE_CALLBACK] })
    expect((await post('/oauth/register', ' '.repeat(20_000), 'application/json')).status).toBe(413)
  })
})

it('claude.ai peut annoncer son nom à sa porte et pour ses jetons, nulle part ailleurs', async () => {
  const id = await newTree()
  const { access_token: token } = await connect(id)
  const send = async (path: string, origin: string, headers: Record<string, string> = {}) =>
    (await server.app.request(`${SITE}/api${path}`, { method: 'POST', headers: { origin, host: new URL(SITE).host, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) })).status
  expect(await send('/mcp', 'https://claude.ai', { authorization: `Bearer ${token}` })).toBe(200)
  expect(await send('/mcp', 'https://ailleurs.example', { authorization: `Bearer ${token}` })).toBe(403)
  expect([await send('/oauth/token', 'https://claude.ai'), await send('/oauth/token', 'https://ailleurs.example')]).toEqual([400, 403])
  for (const path of ['/claude/authorization', '/claude', '/trees']) expect(await send(path, 'https://claude.ai', { cookie: owner.cookie }), path).toBe(403)
})

describe('page d’autorisation', () => {
  it('n’ouvre rien tant que le code n’est pas échangé, et refuse toute demande douteuse', async () => {
    const id = await newTree()
    expect((await accept(id, { query: query({ redirect_uri: 'https://ailleurs.example/' }) })).status).toBe(400)
    expect((await accept(id, { query: query({ client_id: 'autre' }) })).status).toBe(400)
    expect((await accept(id, { query: query({ code_challenge_method: 'plain' }) })).status).toBe(400)
    expect((await accept(id, { query: undefined })).status).toBe(400)
    expect((await accept(id, { trees: [] })).status).toBe(400)
    expect((await accept(id, { trees: [{ treeId: 999 }] })).status).toBe(404)
    expect((await accept(id)).status).toBe(200)
    expect(await links()).toEqual([])
  })

  it('demande une session du propriétaire, depuis l’application elle-même', async () => {
    const id = await newTree()
    expect((await accept(id, {}, new Browser(server))).status).toBe(401)
    expect((await owner.request('POST', '/api/claude/authorization', { query: query(), name: 'a', trees: [{ treeId: id }] }, { origin: 'https://ailleurs.example' })).status).toBe(403)
    await owner.request('POST', `/api/trees/${id}/shares`, { email: guest.email, role: 'editor', seesLiving: true })
    const cousin = new Browser(server)
    await cousin.signIn(guest)
    expect((await accept(id, {}, cousin)).status).toBe(403)
    // Même avec son propre espace, il n'ouvre pas l'arbre d'un autre.
    await owner.request('POST', '/api/account/authorized', { email: guest.email })
    expect((await accept(id, {}, cousin)).status).toBe(404)
    // Un jeton de Claude n'accepte pas à la place du propriétaire.
    const { access_token: token } = await connect(id)
    const byToken = await server.app.request(`${SITE}/api/claude/authorization`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ query: query(), name: 'a', trees: [{ treeId: id }] }) })
    expect(byToken.status).toBe(401)
  })

  it('compte avec les autres connexions', async () => {
    const id = await newTree()
    const codes = [await codeFor(id), await codeFor(id)]
    for (let rank = 1; rank < MAX_CLAUDE_LINKS; rank++) await owner.request('POST', '/api/claude', { name: 'a', trees: [{ treeId: id }] })
    expect((await exchange(codes[0]!)).status).toBe(200)
    expect((await accept(id)).status).toBe(409)
    expect((await exchange(codes[1]!)).body).toMatchObject({ error: 'invalid_grant' })
    expect(await links()).toHaveLength(MAX_CLAUDE_LINKS)
  })
})

describe('code', () => {
  it('ne vaut rien sans le secret de claude.ai, et un essai raté le brûle', async () => {
    const id = await newTree()
    for (const change of [{ code_verifier: randomBytes(32).toString('base64url') }, { code_verifier: '' }, { code_verifier: challenge }, { client_id: 'autre' }, { redirect_uri: 'https://ailleurs.example/' }]) {
      const code = await codeFor(id)
      expect(await exchange(code, change), JSON.stringify(change)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } })
      expect((await exchange(code)).body.error).toBe('invalid_grant')
    }
    expect((await exchange(await codeFor(id), { resource: 'https://ailleurs.example/api/mcp' })).body.error).toBe('invalid_target')
    expect((await exchange('gen_inconnu')).body.error).toBe('invalid_grant')
    expect(await links()).toEqual([])
  })

  it('sert une fois : présenté de nouveau, il coupe ce qu’il a ouvert', async () => {
    const code = await codeFor(await newTree())
    const { status, cache, body } = await exchange(code)
    expect([status, cache, body.token_type, body.expires_in]).toEqual([200, 'no-store', 'Bearer', 3600])
    expect(await opens(body.access_token!)).toBe(true)
    expect((await exchange(code)).body.error).toBe('invalid_grant')
    expect(await opens(body.access_token!)).toBe(false)
    expect((await renew(body.refresh_token!)).body.error).toBe('invalid_grant')
    expect(await links()).toEqual([])
  })

  it('présenté deux fois au même moment, ne laisse rien d’ouvert', async () => {
    const code = await codeFor(await newTree())
    const answers = await Promise.all([exchange(code), exchange(code)])
    for (const { body } of answers) if (body.access_token) expect(await opens(body.access_token)).toBe(false)
    expect(await links()).toEqual([])
  })

  it('expire en cinq minutes, et suit les droits du compte jusqu’au bout', async () => {
    const id = await newTree()
    const late = await codeFor(id)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5 * 60_000 + 1 })
    expect((await exchange(late)).body.error).toBe('invalid_grant')
    vi.useRealTimers()
    const orphan = await codeFor(id)
    await owner.request('DELETE', `/api/trees/${id}`)
    expect((await exchange(orphan)).body.error).toBe('invalid_grant')
  })
})

it('pendant un long import, demande de réessayer sans user ni le code ni le jeton', async () => {
  const id = await newTree()
  const { user_id: userId } = server.db.$client.prepare('SELECT owner_id AS user_id FROM trees WHERE id = ?').get(id) as { user_id: string }
  const authorizations = new ClaudeAuthorizations(server.db, SITE, { exchange: 0, renew: 0 })
  const code = new URL(authorizations.accept(userId, { name: 'a', trees: [{ treeId: id, seesLiving: false }] }, { clientId: 'claude-ai', challenge, state: undefined })).searchParams.get('code')!
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, client_id: 'claude-ai', code_verifier: VERIFIER }).toString()
  const other = openAgain(server.dataDir)
  other.$client.exec('BEGIN IMMEDIATE')
  expect(await authorizations.answer(form)).toMatchObject({ status: 503, body: { error: 'temporarily_unavailable' } })
  other.$client.exec('COMMIT')
  const { body } = await authorizations.answer(form)
  const renewal = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: String(body.refresh_token) }).toString()
  other.$client.exec('BEGIN IMMEDIATE')
  expect((await authorizations.answer(renewal)).status).toBe(503)
  other.$client.exec('COMMIT')
  other.$client.close()
  expect((await authorizations.answer(renewal)).status).toBe(200)
})

describe('jetons', () => {
  it('n’ouvrent que la porte de Claude, chacun pour son usage', async () => {
    const id = await newTree()
    const { access_token: token, refresh_token: refresh } = await connect(id)
    expect([await opens(token!), await opens(refresh!)]).toEqual([true, false])
    expect((await renew(token!)).body.error).toBe('invalid_grant')
    const { token: personal } = (await (await owner.request('POST', '/api/claude', { name: 'a', trees: [{ treeId: id }] })).json()) as NewClaudeLink
    expect((await renew(personal)).body.error).toBe('invalid_grant')
    for (const path of ['/trees', `/trees/${id}/compact`, '/claude', '/account']) {
      expect((await server.app.request(`${SITE}/api${path}`, { headers: { authorization: `Bearer ${token}` } })).status, path).toBe(401)
    }
    const stored = JSON.stringify([server.db.$client.prepare('SELECT * FROM claude_grants').all(), server.db.$client.prepare('SELECT * FROM claude_tokens').all()])
    expect(stored).not.toContain(token!.slice(4))
    expect(stored).not.toContain(refresh!.slice(4))
  })

  it('se renouvellent, et une copie présentée plus tard coupe tout', async () => {
    const { refresh_token: first } = await connect(await newTree())
    const second = (await renew(first!)).body
    expect(await opens(second.access_token!)).toBe(true)
    // Deux serveurs de claude.ai peuvent renouveler au même moment.
    const twin = (await renew(first!)).body
    expect([await opens(twin.access_token!), await opens(second.access_token!)]).toEqual([true, true])

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + CLAUDE_REPLAY_MS + 1 })
    const third = (await renew(second.refresh_token!)).body
    expect(await opens(third.access_token!)).toBe(true)
    expect((await renew(first!)).body.error).toBe('invalid_grant')
    expect([await opens(third.access_token!), await opens(twin.access_token!)]).toEqual([false, false])
    expect((await renew(third.refresh_token!)).body.error).toBe('invalid_grant')
  })

  it('expirent au bout d’une heure, et la connexion au bout d’un an, renouvelée ou non', async () => {
    const { access_token: token, refresh_token: refresh } = await connect(await newTree())
    const [link] = await links()
    const now = Date.now()
    expect(findClaudeLink(server.db, hashToken(token!), now + CLAUDE_ACCESS_MS - 5000)).toBeDefined()
    expect(findClaudeLink(server.db, hashToken(token!), now + CLAUDE_ACCESS_MS)).toBeUndefined()
    vi.useFakeTimers({ toFake: ['Date'], now: link!.expiresAt - 1000 })
    const last = (await renew(refresh!)).body
    expect(await opens(last.access_token!)).toBe(true)
    vi.setSystemTime(link!.expiresAt)
    expect(await opens(last.access_token!)).toBe(false)
    expect((await renew(last.refresh_token!)).body.error).toBe('invalid_grant')
  })

  it('ne survivent ni au ménage, ni à une sauvegarde, ni à un compte retiré', async () => {
    const count = () => (server.db.$client.prepare('SELECT count(*) AS n FROM claude_grants').get() as { n: number }).n
    const { refresh_token: refresh } = await connect(await newTree())
    await renew(refresh!)
    expect(count()).toBe(4)
    forgetExpired(server.db, Date.now() + 31 * DAY)
    expect(count()).toBe(1)
    forgetSessions(server.db)
    expect(count()).toBe(0)
    await owner.signIn(ownerProfile)

    await owner.request('POST', '/api/account/authorized', { email: guest.email })
    const cousin = new Browser(server)
    await cousin.signIn(guest)
    const own = await newTree(cousin)
    const url = ((await (await accept(own, {}, cousin)).json()) as { url: string }).url
    const { body } = await exchange(new URL(url).searchParams.get('code')!)
    expect(await opens(body.access_token!)).toBe(true)
    await owner.request('DELETE', `/api/account/authorized/${guest.email}`)
    expect(await opens(body.access_token!)).toBe(false)
    expect((await renew(body.refresh_token!)).body.error).toBe('invalid_grant')
  })

  it('refuse une demande mal formée sans rien en écrire dans le journal', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect((await askToken({ grant_type: 'password' })).body.error).toBe('unsupported_grant_type')
    expect((await askToken({ grant_type: 'refresh_token', refresh_token: 'a' }, 'text/plain')).body.error).toBe('invalid_request')
    expect((await (await post('/oauth/token', 'grant_type=refresh_token&refresh_token=a&refresh_token=b', 'application/x-www-form-urlencoded')).json())).toMatchObject({ error: 'invalid_request' })
    expect((await post('/oauth/token', 'a'.repeat(20_000), 'application/x-www-form-urlencoded')).status).toBe(413)
    expect(log).not.toHaveBeenCalled()
    log.mockRestore()
  })
})

it('seule la page d’autorisation peut être retrouvée par la fenêtre qui l’a ouverte, et aucune ne se met dans un cadre', async () => {
  const read = async (path: string) => {
    const { headers } = await server.app.request(`${SITE}${path}`)
    return [headers.get('cross-origin-opener-policy'), headers.get('x-frame-options')]
  }
  expect(await read('/claude/autoriser?state=a')).toEqual(['unsafe-none', 'DENY'])
  expect([await read('/claude'), await read('/')]).toEqual([['same-origin', 'DENY'], ['same-origin', 'DENY']])
})

it('n’existe pas sans connexion Google', async () => {
  const local = await startTestServer()
  const status = async (path: string, method = 'GET') => (await local.app.request(`http://localhost${path}`, { method })).status
  expect(await status('/.well-known/oauth-authorization-server')).toBe(404)
  expect([await status('/api/oauth/token', 'POST'), await status('/api/oauth/register', 'POST'), await status('/api/claude/authorization', 'POST')]).toEqual([404, 404, 404])
  local.close()
})

it('revient à la page d’autorisation après le passage par Google', async () => {
  const visitor = new Browser(server)
  const page = `/claude/autoriser?${query({ state: "a+b c/d*'é~" })}`
  const start = await visitor.request('POST', '/api/auth/sign-in/social', { provider: 'google', callbackURL: page, errorCallbackURL: '/connexion' })
  const { url } = (await start.json()) as { url: string }
  const end = await visitor.request('GET', `/api/auth/callback/google?code=code-fictif&state=${encodeURIComponent(new URL(url).searchParams.get('state')!)}`)
  expect(new URL(end.headers.get('location')!, SITE).search).toBe(new URL(page, SITE).search)
})

