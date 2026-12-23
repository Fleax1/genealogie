import { and, eq } from 'drizzle-orm'
import type { TreeInput } from '../../../core/tree/trees.ts'
import type { AppDatabase } from '../../db/database.ts'
import { trees, treeSnapshots } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { hasIndividual } from '../queries.ts'
import { forgetGuestsWithoutTree } from './accounts.ts'

/** Retire d'une sauvegarde les états d'avant import : leurs images n'y sont pas, et elle doublerait de taille. */
export const forgetSnapshots = (db: AppDatabase): void => void db.delete(treeSnapshots).run()

export function createTree(db: AppDatabase, userId: string, input: TreeInput): number {
  const now = Date.now()
  const { id } = db
    .insert(trees)
    .values({ ...input, ownerId: userId, createdAt: now, updatedAt: now, updatedBy: userId })
    .returning({ id: trees.id })
    .get()
  return id
}

export type TreeChange = Partial<TreeInput & { rootId: number }>

/** Faux si la racine demandée n'est pas dans cet arbre. Rien n'est alors modifié. */
export function updateTree(db: AppDatabase, scope: TreeScope, change: TreeChange): boolean {
  return db.transaction(
    (tx) => {
      if (change.rootId !== undefined && !hasIndividual(tx, scope, change.rootId)) return false
      tx.update(trees)
        .set({ ...change, updatedAt: Date.now(), updatedBy: scope.userId })
        .where(eq(trees.id, scope.treeId))
        .run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Efface l'arbre et tout ce qui porte son identifiant. */
export function deleteTree(db: AppDatabase, scope: TreeScope): void {
  db.transaction(
    (tx) => {
      tx.delete(trees).where(and(eq(trees.id, scope.treeId), eq(trees.ownerId, scope.userId))).run()
      forgetGuestsWithoutTree(tx)
    },
    { behavior: 'immediate' },
  )
}
