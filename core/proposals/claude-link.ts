/** Connexion de Claude à des arbres, par un jeton personnel. Elle donne la lecture, et le droit de proposer : jamais celui de modifier. */

export const CLAUDE_LINK_DAYS = 365
export const CLAUDE_LINK_NAME_MAX = 60
/** Connexions ouvertes en même temps, par compte. */
export const MAX_CLAUDE_LINKS = 10
const MAX_TREES = 200

/** Durée d'un jeton d'accès de claude.ai, qui le renouvelle tout seul. */
export const CLAUDE_ACCESS_MS = 3600 * 1000
/** Un renouvellement demandé deux fois de suite, par deux serveurs de claude.ai ou après une coupure, reste accepté. */
export const CLAUDE_REPLAY_MS = 60 * 1000
/** Temps pendant lequel la copie d'un jeton déjà renouvelé est reconnue. */
export const CLAUDE_REPLACED_DAYS = 30

export interface ClaudeTreeAccess {
  treeId: number
  /** Faux par défaut : les personnes vivantes arrivent masquées. */
  seesLiving: boolean
}
export interface ClaudeLinkInput {
  name: string
  trees: ClaudeTreeAccess[]
}
export interface ClaudeLink extends ClaudeLinkInput {
  id: string
  createdAt: number
  expiresAt: number
  /** null tant que Claude ne s'en est jamais servi. */
  lastUsedAt: number | null
}
/** Réponse à la création : le jeton n'est montré qu'ici, et n'est gardé nulle part. */
export interface NewClaudeLink {
  token: string
  links: ClaudeLink[]
}

/** Nom nettoyé, ou undefined s'il est vide ou trop long. */
export function readLinkName(value: unknown): string | undefined {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return name && name.length <= CLAUDE_LINK_NAME_MAX ? name : undefined
}

/** Arbres choisis, au moins un et chacun une fois. Sans réponse claire sur les personnes vivantes, elles sont masquées. */
export function readClaudeTrees(value: unknown): ClaudeTreeAccess[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_TREES) return undefined
  const trees = value.map((one: unknown) => (typeof one === 'object' && one !== null ? (one as Record<string, unknown>) : {}))
  if (!trees.every(({ treeId }) => Number.isSafeInteger(treeId)) || new Set(trees.map(({ treeId }) => treeId)).size < trees.length) return undefined
  return trees.map(({ treeId, seesLiving }) => ({ treeId: treeId as number, seesLiving: seesLiving === true }))
}

/** Commande à coller dans un terminal où Claude Code est installé. */
export const claudeCommand = (origin: string, token: string): string =>
  `claude mcp add --transport http --scope user genealogie ${origin}/api/mcp --header "Authorization: Bearer ${token}"`
