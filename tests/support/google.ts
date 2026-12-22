import { vi } from 'vitest'
import type { GoogleAccess } from '../../server/config.ts'
import type { TestServer } from './server.ts'

export const access: GoogleAccess = {
  mode: 'google',
  publicUrl: 'https://genealogie.example',
  ownerEmail: 'proprietaire@example.com',
  clientId: 'client-fictif',
  clientSecret: 'secret-fictif',
  sessionSecret: 'secret-de-test-assez-long-pour-passer',
}

export interface GoogleProfile {
  sub: string
  email: string
  email_verified?: boolean
}
export const ownerProfile: GoogleProfile = { sub: 'google-1', email: access.ownerEmail }

/** Remplace Google : tout échange de code donne ce compte. */
export function pretendGoogle(profile: GoogleProfile) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const claims = {
    iss: 'https://accounts.google.com', aud: access.clientId, iat: now, exp: now + 3600,
    name: 'Personne fictive', email_verified: true, ...profile,
  }
  const idToken = `${encode({ alg: 'RS256', kid: 'test' })}.${encode(claims)}.${Buffer.from('signature').toString('base64url')}`
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!url.startsWith('https://oauth2.googleapis.com/token')) throw new Error(`Appel inattendu : ${url}`)
    return Promise.resolve(Response.json({ access_token: 'jeton-google', refresh_token: 'jeton-long', id_token: idToken, token_type: 'Bearer', expires_in: 3600 }))
  })
}

/** Cookies d'un navigateur fictif. */
export class Browser {
  readonly #cookies = new Map<string, string>()
  readonly #server: TestServer
  readonly #userAgent: string

  constructor(server: TestServer, userAgent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36') {
    this.#server = server
    this.#userAgent = userAgent
  }

  get cookie(): string {
    return [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const url = new URL(path, access.publicUrl)
    const response = await this.#server.app.request(url, {
      method,
      headers: {
        host: url.host,
        'user-agent': this.#userAgent,
        ...(method !== 'GET' && { origin: access.publicUrl }),
        ...(this.#cookies.size > 0 && { cookie: this.cookie }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line) ?? []
      if (!name || value === undefined) continue
      if (value === '' || /max-age=0/i.test(line)) this.#cookies.delete(name)
      else this.#cookies.set(name, value)
    }
    return response
  }

  /** Parcours complet, de l'écran de connexion au retour de Google. Renvoie l'adresse d'arrivée. */
  signIn(profile: GoogleProfile): Promise<URL> {
    return this.#throughGoogle(profile, '/api/auth/sign-in/social', '/')
  }

  /** Relie un autre compte Google à celui qui est connecté. Renvoie l'adresse d'arrivée. */
  link(profile: GoogleProfile): Promise<URL> {
    return this.#throughGoogle(profile, '/api/auth/link-social', '/compte')
  }

  async #throughGoogle(profile: GoogleProfile, path: string, errorCallbackURL: string): Promise<URL> {
    pretendGoogle(profile)
    const start = await this.request('POST', path, { provider: 'google', callbackURL: '/arbres/1', errorCallbackURL })
    const { url } = (await start.json()) as { url: string }
    const state = new URL(url).searchParams.get('state') ?? ''
    const end = await this.request('GET', `/api/auth/callback/google?code=code-fictif&state=${encodeURIComponent(state)}`)
    return new URL(end.headers.get('location') ?? '', access.publicUrl)
  }

  async isSignedIn(): Promise<boolean> {
    const response = await this.request('GET', '/api/session')
    return ((await response.json()) as { isSignedIn: boolean }).isSignedIn
  }
}
