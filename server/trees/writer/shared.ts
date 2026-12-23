import { eq } from 'drizzle-orm'
import type { AppDatabase } from '../../db/database.ts'
import { users } from '../../db/schema.ts'

/**
 * Ce dossier est le service d'écriture unique : aucune autre partie de l'application ne modifie
 * la base, un test le vérifie. Il enregistre l'auteur, l'origine et le statut.
 */

export const DAY = 24 * 3600 * 1000

export type Writer = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'delete' | 'get'>

/** Un invité parti sans laisser de trace ne peut plus être l'auteur. */
export function authorReader(tx: Writer, fallback: string) {
  const known = new Map<string, boolean>()
  return (id: string) => {
    if (!known.has(id)) known.set(id, tx.select({ id: users.id }).from(users).where(eq(users.id, id)).get() !== undefined)
    return known.get(id) ? id : fallback
  }
}
