import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { APP_NAME } from '../../core/app.ts'
import { answerUrl, AUTHORIZE_PAGE, CLAUDE_CALLBACK, CLAUDE_CLIENT, CLAUDE_DOOR, isSameResource, type AuthorizationRequest } from '../../core/proposals/claude-authorization.ts'
import { CLAUDE_ACCESS_MS, type ClaudeLinkInput } from '../../core/proposals/claude-link.ts'
import { isBusy, whenFree, type AppDatabase } from '../db/database.ts'
import { openClaudeGrant, renewClaudeGrant, revokeClaudeLink } from '../trees/writer/claude-links.ts'

/**
 * Connexion depuis claude.ai (OAuth 2.1, code protégé par PKCE). Le propriétaire accepte sur une page de l'application, claude.ai
 * reçoit un code qui ne sert qu'une fois, et l'échange contre des jetons. Ceux-ci n'ouvrent que la porte de Claude.
 */

const PREFIX = 'gen_'
/** Un jeton neuf. Il a 256 bits de hasard : son empreinte seule suffit, sans sel. */
export const newToken = (): string => PREFIX + randomBytes(32).toString('base64url')
export const isToken = (text: string | undefined): text is string => text?.startsWith(PREFIX) === true
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')

const CODE_MS = 5 * 60_000
/** claude.ai attend dix secondes pour un échange et trente pour un renouvellement : mieux vaut renoncer avant lui, sans rien changer. */
const PATIENCE = { exchange: 7_000, renew: 20_000 }

/** Ce qu'un client lit pour savoir où demander l'accès. Aucune donnée d'arbre, aucun réglage. */
export const doorDocumentUrl = (origin: string): string => `${origin}/.well-known/oauth-protected-resource${CLAUDE_DOOR}`
export function discoveryDocument(path: string, origin: string): object | undefined {
  if (path === '/.well-known/oauth-protected-resource' || path === `/.well-known/oauth-protected-resource${CLAUDE_DOOR}`) {
    return { resource: origin + CLAUDE_DOOR, resource_name: APP_NAME, authorization_servers: [origin], bearer_methods_supported: ['header'] }
  }
  if (path !== '/.well-known/oauth-authorization-server') return undefined
  return {
    issuer: origin,
    authorization_endpoint: origin + AUTHORIZE_PAGE,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  }
}

/** Réponse à un client, dans la forme prévue par la norme. */
export interface OAuthAnswer {
  status: 200 | 201 | 400 | 503
  body: Record<string, unknown>
}
const refuse = (error: string, description: string, status: 400 | 503 = 400): OAuthAnswer => ({ status, body: { error, error_description: description } })
const INVALID_GRANT = refuse('invalid_grant', 'Cette autorisation n’est plus valable. Reconnecte l’application depuis Claude.')
const BUSY = refuse('temporarily_unavailable', 'Un import est en cours. Réessaie dans un moment.', 503)

/** claude.ai s'enregistre avant chaque connexion. Il reçoit toujours le même nom, et rien n'est gardé. */
export function registerClient(body: Record<string, unknown>): OAuthAnswer {
  const { redirect_uris: uris } = body
  if (!Array.isArray(uris) || !uris.includes(CLAUDE_CALLBACK)) {
    return refuse('invalid_redirect_uri', 'Seul claude.ai se connecte ainsi. Pour Claude Code, crée une connexion sur la page « Connecter Claude ».')
  }
  return {
    status: 201,
    body: {
      client_id: CLAUDE_CLIENT, client_name: 'Claude', redirect_uris: [CLAUDE_CALLBACK],
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    },
  }
}

interface PendingCode {
  userId: string
  input: ClaudeLinkInput
  request: AuthorizationRequest
  expiresAt: number
  isUsed: boolean
  /** Connexion ouverte avec ce code. */
  linkId?: string
}

const matchesChallenge = (verifier: string | undefined, challenge: string): boolean => {
  if (verifier === undefined || !/^[\w.~-]{43,128}$/.test(verifier)) return false
  // Une empreinte SHA-256 a toujours la même longueur, et la demande a déjà été vérifiée.
  return timingSafeEqual(Buffer.from(createHash('sha256').update(verifier).digest('base64url')), Buffer.from(challenge))
}

export class ClaudeAuthorizations {
  readonly #db: AppDatabase
  readonly #origin: string
  /** Codes en attente, par empreinte. En mémoire seulement : après un redémarrage, il suffit de recommencer. */
  readonly #codes = new Map<string, PendingCode>()

  readonly #patience: typeof PATIENCE

  constructor(db: AppDatabase, origin: string, patience = PATIENCE) {
    this.#patience = patience
    this.#db = db
    this.#origin = origin
  }

  /** Le propriétaire a accepté. Rien n'est ouvert tant que claude.ai n'a pas échangé le code. */
  accept(userId: string, input: ClaudeLinkInput, request: AuthorizationRequest, now = Date.now()): string {
    for (const [hash, { expiresAt }] of this.#codes) if (expiresAt <= now) this.#codes.delete(hash)
    const code = newToken()
    this.#codes.set(hashToken(code), { userId, input, request, expiresAt: now + CODE_MS, isUsed: false })
    return answerUrl(request, this.#origin, { code })
  }

  /** Demande de jetons, telle que claude.ai l'envoie : un formulaire. */
  async answer(form: string, now = Date.now()): Promise<OAuthAnswer> {
    const params = new URLSearchParams(form)
    const names = [...params.keys()]
    if (new Set(names).size < names.length) return refuse('invalid_request', 'Un paramètre est donné deux fois.')
    const read = (name: string) => params.get(name) ?? undefined
    const resource = read('resource')
    if (resource !== undefined && !isSameResource(resource, this.#origin)) return refuse('invalid_target', 'Cette adresse n’est pas celle de cette application.')
    const type = read('grant_type')
    if (type === 'authorization_code') return this.#exchange(read, now)
    if (type === 'refresh_token') return this.#renew(read('refresh_token'), now)
    return refuse(type === undefined ? 'invalid_request' : 'unsupported_grant_type', 'Cette demande n’est pas comprise.')
  }

  async #exchange(read: (name: string) => string | undefined, now: number): Promise<OAuthAnswer> {
    const hash = hashToken(read('code') ?? '')
    const pending = this.#codes.get(hash)
    if (!pending) return INVALID_GRANT
    if (pending.isUsed) {
      // Un code présenté deux fois a été copié : ce qu'il a ouvert est refermé.
      this.#codes.delete(hash)
      const { linkId } = pending
      if (linkId !== undefined) await whenFree(() => revokeClaudeLink(this.#db, pending.userId, linkId))
      return INVALID_GRANT
    }
    // Avant toute attente : deux demandes au même moment ne passent pas toutes les deux.
    pending.isUsed = true
    const { request, input, userId, expiresAt } = pending
    const redirect = read('redirect_uri')
    const isValid = expiresAt > now && read('client_id') === request.clientId && (redirect === undefined || redirect === CLAUDE_CALLBACK) && matchesChallenge(read('code_verifier'), request.challenge)
    if (!isValid) return INVALID_GRANT
    const [access, refresh] = [newToken(), newToken()]
    const written = await this.#write(() => openClaudeGrant(this.#db, userId, input, { access: hashToken(access), refresh: hashToken(refresh), unused: hashToken(newToken()) }, now), this.#patience.exchange)
    if (!written) {
      pending.isUsed = false
      return BUSY
    }
    const linkId = written.value
    if (linkId === undefined) return INVALID_GRANT
    if (this.#codes.get(hash) !== pending) {
      // Le code est revenu pendant l'écriture.
      await whenFree(() => revokeClaudeLink(this.#db, userId, linkId))
      return INVALID_GRANT
    }
    pending.linkId = linkId
    return this.#tokens(access, refresh)
  }

  async #renew(token: string | undefined, now: number): Promise<OAuthAnswer> {
    if (!isToken(token)) return INVALID_GRANT
    const [access, refresh] = [newToken(), newToken()]
    const written = await this.#write(() => renewClaudeGrant(this.#db, hashToken(token), { access: hashToken(access), refresh: hashToken(refresh) }, now), this.#patience.renew)
    if (!written) return BUSY
    return written.value ? this.#tokens(access, refresh) : INVALID_GRANT
  }

  /** undefined si un import occupe la base trop longtemps : rien n'est alors écrit. */
  async #write<T>(write: () => T, patience: number): Promise<{ value: T } | undefined> {
    try {
      return { value: await whenFree(write, patience) }
    } catch (error) {
      if (isBusy(error)) return undefined
      throw error
    }
  }

  #tokens(access: string, refresh: string): OAuthAnswer {
    return { status: 200, body: { access_token: access, token_type: 'Bearer', expires_in: CLAUDE_ACCESS_MS / 1000, refresh_token: refresh } }
  }
}
