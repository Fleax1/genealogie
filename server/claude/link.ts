import { createMcpHandler } from '@modelcontextprotocol/server'
import { whenFree, type AppDatabase } from '../db/database.ts'
import { findClaudeLink } from '../trees/access.ts'
import type { Shields } from '../trees/shields.ts'
import { touchClaudeLink } from '../trees/writer/claude-links.ts'
import { doorDocumentUrl, hashToken, isToken } from './authorization.ts'
import type { ClaudeFiles } from './files.ts'
import { ClaudeSources } from './sources.ts'
import { createClaudeServer } from './tools.ts'

/** Une question tient largement dans cette taille. */
const MAX_BODY = 256 * 1024
const HOUR = 3600 * 1000

/** Porte d'entrée de Claude. Seul un jeton l'ouvre : la session d'un navigateur n'y sert à rien, et un jeton n'ouvre rien d'autre. `origin` : adresse publique, si claude.ai peut demander l'accès. */
export function createClaudeDoor(db: AppDatabase, shields: Shields, files: ClaudeFiles, origin?: string): (request: Request) => Promise<Response> {
  const sources = new ClaudeSources(db, shields)
  const handler = createMcpHandler(({ authInfo }) => createClaudeServer({ db, shields, sources, files, linkId: authInfo?.clientId ?? '', origin: String(authInfo?.extra?.origin ?? '') }), {
    responseMode: 'json',
    logger: {},
    maxRequestBodySize: MAX_BODY,
    maxSubscriptions: 20,
    // Rien de ce que la bibliothèque écrirait d'elle-même. Le message d'une erreur peut citer la question, donc un nom : seul son type est écrit.
    onerror: (error) => console.error(`Demande de Claude refusée : ${error.name}`),
  })
  // Sans jeton valable, claude.ai lit ici où demander l'accès ou le renouveler.
  const challenge = origin === undefined ? 'Bearer' : `Bearer resource_metadata="${doorDocumentUrl(origin)}"`
  return async (request) => {
    const [, token] = /^Bearer (\S{1,200})$/i.exec(request.headers.get('authorization') ?? '') ?? []
    const now = Date.now()
    const link = isToken(token) ? findClaudeLink(db, hashToken(token), now) : undefined
    if (!link) {
      return Response.json({ error: 'Jeton absent, expiré ou retiré. Crée une connexion dans l’application, sur la page « Connecter Claude ».' }, { status: 401, headers: { 'WWW-Authenticate': token === undefined ? challenge : `${challenge}${origin === undefined ? ' ' : ', '}error="invalid_token"` } })
    }
    // Une fois par heure suffit pour dire si la connexion sert encore. La réponse n'attend pas cette écriture.
    if (link.lastUsedAt === null || now - link.lastUsedAt > HOUR) void whenFree(() => touchClaudeLink(db, link.id, now)).catch(() => undefined)
    return handler.fetch(request, { authInfo: { token: '', clientId: link.id, scopes: [], extra: { origin: origin ?? new URL(request.url).origin } } })
  }
}
