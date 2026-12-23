import { randomUUID } from 'node:crypto'
import { and, eq, gt, lte } from 'drizzle-orm'
import { CLAUDE_ACCESS_MS, CLAUDE_LINK_DAYS, CLAUDE_REPLACED_DAYS, CLAUDE_REPLAY_MS, type ClaudeLinkInput, type ClaudeTreeAccess, MAX_CLAUDE_LINKS } from '../../../core/proposals/claude-link.ts'
import type { AppDatabase } from '../../db/database.ts'
import { claudeGrants, claudeTokens, claudeTokenTrees, trees } from '../../db/schema.ts'
import { hasOwnSpace } from '../queries.ts'
import { DAY, type Writer } from './shared.ts'

/** Claude ne reçoit que les arbres de ce compte, jamais ceux qu'on partage avec lui. */
const ownsAll = (tx: Writer, userId: string, list: readonly ClaudeTreeAccess[]): boolean => {
  const own = new Set(tx.select({ id: trees.id }).from(trees).where(eq(trees.ownerId, userId)).all().map(({ id }) => id))
  return hasOwnSpace(tx, userId) && list.every(({ treeId }) => own.has(treeId))
}
function saveClaudeTrees(tx: Writer, tokenId: string, list: readonly ClaudeTreeAccess[]): void {
  tx.delete(claudeTokenTrees).where(eq(claudeTokenTrees.tokenId, tokenId)).run()
  for (const { treeId, seesLiving } of list) tx.insert(claudeTokenTrees).values({ treeId, tokenId, seesLiving }).run()
}

/** Ce qui empêche ce compte d'ouvrir ces arbres à Claude, s'il y a lieu. */
export function claudeLinkObstacle(db: Writer, userId: string, list: readonly ClaudeTreeAccess[]): 'full' | 'refused' | undefined {
  if (!ownsAll(db, userId, list)) return 'refused'
  return db.select({ id: claudeTokens.id }).from(claudeTokens).where(eq(claudeTokens.userId, userId)).all().length >= MAX_CLAUDE_LINKS ? 'full' : undefined
}
function insertClaudeLink(tx: Writer, userId: string, { name, trees: list }: ClaudeLinkInput, tokenHash: string, now: number): { id: string; expiresAt: number } {
  const link = { id: randomUUID(), expiresAt: now + CLAUDE_LINK_DAYS * DAY }
  tx.insert(claudeTokens).values({ ...link, userId, name, tokenHash, createdAt: now }).run()
  saveClaudeTrees(tx, link.id, list)
  return link
}

/** Ouvre des arbres à Claude. Seule l'empreinte de son jeton est gardée. */
export function createClaudeLink(db: AppDatabase, userId: string, input: ClaudeLinkInput, tokenHash: string): 'done' | 'full' | 'refused' {
  return db.transaction(
    (tx) => {
      const obstacle = claudeLinkObstacle(tx, userId, input.trees)
      if (!obstacle) insertClaudeLink(tx, userId, input, tokenHash, Date.now())
      return obstacle ?? 'done'
    },
    { behavior: 'immediate' },
  )
}

/** Empreintes de deux jetons neufs. */
export interface GrantHashes {
  access: string
  refresh: string
}
const saveGrants = (tx: Writer, link: { id: string; expiresAt: number }, { access, refresh }: GrantHashes, now: number): void =>
  void tx.insert(claudeGrants).values([
    { hash: access, tokenId: link.id, kind: 'access', expiresAt: Math.min(now + CLAUDE_ACCESS_MS, link.expiresAt) },
    { hash: refresh, tokenId: link.id, kind: 'refresh', expiresAt: link.expiresAt },
  ]).run()

/** Ouvre des arbres à claude.ai, une fois la page d'autorisation acceptée. `unused` : empreinte d'un jeton personnel que personne ne connaît. */
export function openClaudeGrant(db: AppDatabase, userId: string, input: ClaudeLinkInput, hashes: GrantHashes & { unused: string }, now = Date.now()): string | undefined {
  return db.transaction(
    (tx) => {
      if (claudeLinkObstacle(tx, userId, input.trees)) return undefined
      const link = insertClaudeLink(tx, userId, input, hashes.unused, now)
      saveGrants(tx, link, hashes, now)
      return link.id
    },
    { behavior: 'immediate' },
  )
}

/**
 * Échange un jeton de renouvellement contre deux jetons neufs. Il ne sert qu'une fois : s'il revient plus tard, quelqu'un en a
 * une copie, et la connexion entière est coupée. Faux si rien n'est donné.
 */
export function renewClaudeGrant(db: AppDatabase, refreshHash: string, hashes: GrantHashes, now = Date.now()): boolean {
  return db.transaction(
    (tx) => {
      const grant = tx.select().from(claudeGrants).where(and(eq(claudeGrants.hash, refreshHash), eq(claudeGrants.kind, 'refresh'), gt(claudeGrants.expiresAt, now))).get()
      const link = grant && tx.select().from(claudeTokens).where(and(eq(claudeTokens.id, grant.tokenId), gt(claudeTokens.expiresAt, now))).get()
      if (!grant || !link || !hasOwnSpace(tx, link.userId)) return false
      if (grant.replacedAt !== null && now - grant.replacedAt > CLAUDE_REPLAY_MS) {
        tx.delete(claudeTokens).where(eq(claudeTokens.id, link.id)).run()
        return false
      }
      tx.delete(claudeGrants).where(and(eq(claudeGrants.tokenId, link.id), lte(claudeGrants.expiresAt, now))).run()
      if (grant.replacedAt === null) {
        tx.update(claudeGrants).set({ replacedAt: now, expiresAt: Math.min(grant.expiresAt, now + CLAUDE_REPLACED_DAYS * DAY) }).where(eq(claudeGrants.hash, refreshHash)).run()
      }
      saveGrants(tx, link, hashes, now)
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Change les arbres d'une connexion, avec effet immédiat. Faux si elle n'existe plus, ou si l'un des arbres n'est pas à ce compte. */
export function changeClaudeLink(db: AppDatabase, userId: string, id: string, list: readonly ClaudeTreeAccess[]): boolean {
  return db.transaction(
    (tx) => {
      const known = tx.select({ id: claudeTokens.id }).from(claudeTokens).where(and(eq(claudeTokens.id, id), eq(claudeTokens.userId, userId))).get()
      if (!known || !ownsAll(tx, userId, list)) return false
      saveClaudeTrees(tx, id, list)
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Coupe une connexion : son jeton ne vaut plus rien, dès maintenant. */
export const revokeClaudeLink = (db: AppDatabase, userId: string, id: string): boolean =>
  db.delete(claudeTokens).where(and(eq(claudeTokens.id, id), eq(claudeTokens.userId, userId))).run().changes > 0

export const touchClaudeLink = (db: AppDatabase, id: string, now: number): void =>
  void db.update(claudeTokens).set({ lastUsedAt: now }).where(eq(claudeTokens.id, id)).run()
