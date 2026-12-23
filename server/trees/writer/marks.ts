import { and, eq } from 'drizzle-orm'
import type { CheckException, Limits as CheckLimits } from '../../../core/research/checks.ts'
import type { Pair } from '../../../core/merge/duplicates.ts'
import type { Position } from '../../../core/places/gazetteer.ts'
import type { MissingField } from '../../../core/research/missing.ts'
import type { AppDatabase } from '../../db/database.ts'
import { checkExceptions, checkLimits, duplicateExceptions, events, exemptions, placePositions } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { hasIndividual } from '../queries.ts'

/** Ignore une information pour ces personnes, ou la signale de nouveau. Faux, sans rien changer, si l'une d'elles n'est pas dans cet arbre. */
export function markField(db: AppDatabase, scope: TreeScope, individualIds: readonly number[], field: MissingField, isMarked: boolean): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      if (!individualIds.every((id) => hasIndividual(tx, scope, id))) return false
      const createdAt = Date.now()
      for (const individualId of individualIds) {
        if (isMarked) {
          tx.insert(exemptions)
            .values({ treeId, individualId, field, authorId: userId, origin: 'manual', status: 'official', createdAt })
            .onConflictDoNothing()
            .run()
        } else {
          tx.delete(exemptions)
            .where(and(eq(exemptions.treeId, treeId), eq(exemptions.individualId, individualId), eq(exemptions.field, field)))
            .run()
        }
      }
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Place un lieu sur la carte. Sans position, il revient à celle que l'appli déduit de son nom. Faux si l'arbre ne cite pas ce lieu. */
export function placeOnMap(db: AppDatabase, { treeId, userId }: TreeScope, place: string, position: Position | null, isApproximate: boolean | null = null): boolean {
  return db.transaction(
    (tx) => {
      if (!tx.select({ id: events.recordId }).from(events).where(and(eq(events.treeId, treeId), eq(events.place, place))).limit(1).get()) return false
      tx.delete(placePositions).where(and(eq(placePositions.treeId, treeId), eq(placePositions.place, place))).run()
      if (position) {
        const [latitude, longitude] = position
        tx.insert(placePositions).values({ treeId, place, latitude, longitude, isApproximate, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Juge normal un contrôle de cohérence, ou le signale de nouveau. Faux si une de ses personnes n'est plus dans cet arbre. */
export function markCheck(db: AppDatabase, scope: TreeScope, { rule, personIds, print }: CheckException, isNormal: boolean): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      if (!personIds.every((id) => hasIndividual(tx, scope, id))) return false
      if (isNormal) {
        tx.insert(checkExceptions).values({ treeId, rule, personIds: [...personIds], print, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).onConflictDoNothing().run()
      } else {
        tx.delete(checkExceptions)
          .where(and(eq(checkExceptions.treeId, treeId), eq(checkExceptions.rule, rule), eq(checkExceptions.personIds, [...personIds]), eq(checkExceptions.print, print))).run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}
/** Retient que deux fiches sont deux personnes, ou l'oublie. Faux si l'une d'elles n'est plus dans cet arbre. */
export function markDistinct(db: AppDatabase, scope: TreeScope, [firstId, secondId]: Pair, isDistinct: boolean): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      if (![firstId, secondId].every((id) => hasIndividual(tx, scope, id))) return false
      if (isDistinct) {
        tx.insert(duplicateExceptions).values({ treeId, firstId, secondId, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).onConflictDoNothing().run()
      } else {
        tx.delete(duplicateExceptions).where(and(eq(duplicateExceptions.treeId, treeId), eq(duplicateExceptions.firstId, firstId), eq(duplicateExceptions.secondId, secondId))).run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}
export function saveCheckLimits(db: AppDatabase, { treeId, userId }: TreeScope, limits: CheckLimits): void {
  const row = { limits, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() } as const
  db.insert(checkLimits).values({ treeId, ...row }).onConflictDoUpdate({ target: checkLimits.treeId, set: row }).run()
}
