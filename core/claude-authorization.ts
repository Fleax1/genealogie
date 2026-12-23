/**
 * Autorisation demandée par claude.ai (OAuth 2.1). La page et le serveur lisent la demande avec les mêmes règles.
 * Un seul client est servi, claude.ai, et la réponse ne part jamais que vers son adresse : aucune autre n'est lue dans la demande.
 */

/** Adresse de retour de claude.ai, de son application mobile et de Claude Desktop, d'après la documentation d'Anthropic. */
export const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
/** Nom donné à claude.ai quand il s'enregistre. Il est le même pour tous : rien n'est gardé. */
export const CLAUDE_CLIENT = 'claude-ai'
/** claude.ai peut aussi se présenter par l'adresse de sa fiche. Elle n'est pas lue : l'adresse de retour est déjà fixée. */
const CLIENT_DOCUMENT = /^https:\/\/claude\.(ai|com)\/[\w./-]{1,200}$/
const STATE_MAX = 4096

export const CLAUDE_DOOR = '/api/mcp'
export const AUTHORIZE_PAGE = '/claude/autoriser'

export interface AuthorizationRequest {
  clientId: string
  /** Empreinte S256 du secret que claude.ai présentera pour échanger le code. */
  challenge: string
  /** Rendu tel quel : claude.ai y reconnaît sa propre demande. */
  state: string | undefined
}

/** Vrai si cette adresse est bien celle de la porte de Claude sur ce site. */
export function isSameResource(text: string, origin: string): boolean {
  const url = URL.parse(text)
  return url !== null && url.href.replace(/\/$/, '') === origin + CLAUDE_DOOR
}

/** undefined pour toute demande qui ne vient pas de claude.ai ou qui n'est pas protégée. Rien n'est alors renvoyé à qui la fait. */
export function readAuthorization(query: string, origin: string): AuthorizationRequest | undefined {
  const params = new URLSearchParams(query)
  const names = [...params.keys()]
  if (new Set(names).size < names.length) return undefined
  const read = (name: string) => params.get(name) ?? undefined
  const [clientId, challenge, state, resource] = [read('client_id'), read('code_challenge'), read('state'), read('resource')]
  if (clientId === undefined || (clientId !== CLAUDE_CLIENT && !CLIENT_DOCUMENT.test(clientId))) return undefined
  if (read('redirect_uri') !== CLAUDE_CALLBACK || read('response_type') !== 'code') return undefined
  if (read('code_challenge_method') !== 'S256' || challenge === undefined || !/^[\w-]{43}$/.test(challenge)) return undefined
  if (resource !== undefined && !isSameResource(resource, origin)) return undefined
  if (state !== undefined && state.length > STATE_MAX) return undefined
  return { clientId, challenge, state }
}

/** Adresse où renvoyer le navigateur, toujours chez claude.ai. `iss` lui dit quel site répond (RFC 9207). */
export function answerUrl({ state }: Pick<AuthorizationRequest, 'state'>, origin: string, answer: { code: string } | { error: 'access_denied' }): string {
  return `${CLAUDE_CALLBACK}?${new URLSearchParams({ ...answer, ...(state !== undefined && { state }), iss: origin }).toString()}`
}
