import { and, eq, gt } from 'drizzle-orm'
import type { ShareBranch } from '../../core/branch.ts'
import type { ShareRole, TreeAccess } from '../../core/sharing.ts'
import type { AppDatabase } from '../db/database.ts'
import { claudeGrants, claudeTokens, shares, trees } from '../db/schema.ts'
import { hasOwnSpace, readClaudeTrees } from './queries.ts'

declare const granted: unique symbol

/**
 * Preuve qu'un utilisateur a accès à un arbre. Seul ce module en crée : toute
 * lecture ou écriture d'un arbre en demande une, et donc un identifiant d'arbre.
 * Elle dit aussi ce qu'il peut y faire et s'il voit les personnes vivantes.
 */
export interface TreeScope extends Readonly<TreeAccess> {
  readonly treeId: number
  readonly userId: string
  readonly [granted]: true
}

const grant = (treeId: number, userId: string, access: TreeAccess) => ({ treeId, userId, ...access }) as TreeScope
const OWNER: TreeAccess = { role: 'owner', seesLiving: true, canDownload: true }

/** Le même accès, sans les personnes vivantes : jamais plus de droits. */
export const withoutLiving = (scope: TreeScope): TreeScope => ({ ...scope, seesLiving: false })

/** Ce que ce droit montre de l'arbre : deux vues différentes ne partagent ni un calcul, ni un fichier préparé. */
export const viewOf = ({ seesLiving, branch }: TreeAccess): string => [seesLiving ? 'entier' : 'masqué', ...(branch ? [branch.kind, branch.personId] : [])].join('.')

type ShareRow = Pick<typeof shares.$inferSelect, 'role' | 'seesLiving' | 'canDownload' | 'branchKind' | 'branchPersonId'>
/** Branche d'un partage. Sans personne de départ, elle reste une branche, vide : le partage ne s'élargit jamais. */
export const branchIn = ({ branchKind, branchPersonId }: Pick<ShareRow, 'branchKind' | 'branchPersonId'>): ShareBranch | null =>
  branchKind === null ? null : { kind: branchKind, personId: branchPersonId ?? 0 }
function accessOf({ role, seesLiving, canDownload, ...row }: ShareRow): TreeAccess {
  const branch = branchIn(row)
  // Une branche ne s'ouvre qu'en lecture : modifier montrerait des fiches entières.
  return branch ? { role: 'reader' satisfies ShareRole, seesLiving, canDownload, branch } : { role, seesLiving, canDownload }
}

/** undefined si l'arbre n'existe pas ou n'est pas ouvert à cet utilisateur : la différence n'est jamais révélée. Relu à chaque demande. */
export function openTree(db: AppDatabase, userId: string, treeId: number): TreeScope | undefined {
  const own = db.select({ id: trees.id }).from(trees).where(and(eq(trees.id, treeId), eq(trees.ownerId, userId))).get()
  // Un compte qui n'est plus autorisé garde ses arbres en base, sans pouvoir les ouvrir.
  if (own && hasOwnSpace(db, userId)) return grant(treeId, userId, OWNER)
  const share = db
    .select()
    .from(shares)
    .where(and(eq(shares.treeId, treeId), eq(shares.userId, userId)))
    .get()
  return share && grant(treeId, userId, accessOf(share))
}

/** Ses arbres, puis ceux qu'on partage avec lui. */
export function openAllTrees(db: AppDatabase, userId: string): TreeScope[] {
  const own = hasOwnSpace(db, userId) ? db.select({ id: trees.id }).from(trees).where(eq(trees.ownerId, userId)).orderBy(trees.id).all() : []
  const shared = db.select().from(shares).where(eq(shares.userId, userId)).orderBy(shares.treeId).all()
  return [...own.map(({ id }) => grant(id, userId, OWNER)), ...shared.map((share) => grant(share.treeId, userId, accessOf(share)))]
}

/** Connexion de Claude qui porte cette empreinte de jeton, personnel ou donné à claude.ai, si elle est encore valable et son compte encore autorisé. */
export function findClaudeLink(db: AppDatabase, tokenHash: string, now = Date.now()): { id: string; lastUsedAt: number | null } | undefined {
  // Un jeton de renouvellement n'ouvre pas la porte : il ne sert qu'à en demander un autre.
  const grant = db.select({ id: claudeGrants.tokenId }).from(claudeGrants).where(and(eq(claudeGrants.hash, tokenHash), eq(claudeGrants.kind, 'access'), gt(claudeGrants.expiresAt, now))).get()
  const isIt = grant ? eq(claudeTokens.id, grant.id) : eq(claudeTokens.tokenHash, tokenHash)
  const found = db.select().from(claudeTokens).where(and(isIt, gt(claudeTokens.expiresAt, now))).get()
  return found && hasOwnSpace(db, found.userId) ? { id: found.id, lastUsedAt: found.lastUsedAt } : undefined
}

/**
 * Arbres ouverts à une connexion de Claude, relus à chaque question. Il ne dépasse jamais les droits de son compte, ne lit que
 * les arbres dont celui-ci est propriétaire, et n'en modifie aucun : il a le droit d'un lecteur, et ses propositions attendent à part.
 */
export function openClaudeTrees(db: AppDatabase, linkId: string, now = Date.now()): TreeScope[] {
  const link = db.select({ userId: claudeTokens.userId }).from(claudeTokens).where(and(eq(claudeTokens.id, linkId), gt(claudeTokens.expiresAt, now))).get()
  if (!link) return []
  return readClaudeTrees(db, linkId).flatMap(({ treeId, seesLiving }) => {
    const scope = openTree(db, link.userId, treeId)
    return scope?.role === 'owner' ? [grant(treeId, link.userId, { role: 'reader', seesLiving: seesLiving && scope.seesLiving, canDownload: false })] : []
  })
}
