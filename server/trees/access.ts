import { and, eq } from 'drizzle-orm'
import type { AppDatabase } from '../db/database.ts'
import { trees } from '../db/schema.ts'

declare const granted: unique symbol

/**
 * Preuve qu'un utilisateur a accès à un arbre. Seul ce module en crée : toute
 * lecture ou écriture d'un arbre en demande une, et donc un identifiant d'arbre.
 */
export interface TreeScope {
  readonly treeId: number
  readonly userId: string
  readonly [granted]: true
}

const grant = (treeId: number, userId: string) => ({ treeId, userId }) as TreeScope

/** undefined si l'arbre n'existe pas ou n'est pas à cet utilisateur : la différence n'est jamais révélée. */
export function openTree(db: AppDatabase, userId: string, treeId: number): TreeScope | undefined {
  const row = db.select({ id: trees.id }).from(trees).where(and(eq(trees.id, treeId), eq(trees.ownerId, userId))).get()
  return row && grant(row.id, userId)
}

export function openAllTrees(db: AppDatabase, userId: string): TreeScope[] {
  const rows = db.select({ id: trees.id }).from(trees).where(eq(trees.ownerId, userId)).orderBy(trees.id).all()
  return rows.map(({ id }) => grant(id, userId))
}
