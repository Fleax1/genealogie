import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm'
import { describeChange, type TreeChange, type TreeHistory } from '../../core/changes.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { isOwner } from '../../core/sharing.ts'
import type { AppDatabase } from '../db/database.ts'
import { changeRecords, changes, familyMembers, records, trees, users } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { readCurrentImport } from './queries.ts'

/** Lecture de l'historique d'un arbre. Il cite tout, personnes vivantes comprises : core/sharing.ts, `canModify`, dit qui le lit. */

type Reader = Pick<AppDatabase, 'select'>
export const HISTORY_PAGE = 50

/** Empreinte d'un enregistrement, pour reconnaître une version dépassée. */
export const revisionOf = (structure: GedcomStructure): string =>
  createHash('sha256').update(JSON.stringify(structure)).digest('base64url').slice(0, 22)

type StoredChange = typeof changes.$inferSelect & { records: (typeof changeRecords.$inferSelect)[] }

function withRecords(db: Reader, { treeId }: TreeScope, list: (typeof changes.$inferSelect)[]): StoredChange[] {
  if (list.length === 0) return []
  const rows = db.select().from(changeRecords)
    .where(and(eq(changeRecords.treeId, treeId), inArray(changeRecords.changeId, list.map(({ id }) => id))))
    .orderBy(asc(changeRecords.recordId)).all()
  const byChange = Map.groupBy(rows, ({ changeId }) => changeId)
  return list.map((change) => ({ ...change, records: byChange.get(change.id) ?? [] }))
}

export function findChange(db: Reader, scope: TreeScope, id: number): StoredChange | undefined {
  const found = db.select().from(changes).where(and(eq(changes.treeId, scope.treeId), eq(changes.id, id))).all()
  return withRecords(db, scope, found)[0]
}

function structuresOf(db: Reader, { treeId }: TreeScope, ids: readonly number[]): Map<number, GedcomStructure> {
  const rows = db.select({ id: records.id, structure: records.structure }).from(records)
    .where(and(eq(records.treeId, treeId), inArray(records.id, [...new Set(ids)]))).all()
  return new Map(rows.map(({ id, structure }) => [id, structure]))
}

/** Un changement s'annule tant que ses fiches sont exactement comme il les a laissées. */
export function isUndoable(db: Reader, scope: TreeScope, change: StoredChange, importId: number): boolean {
  if (change.importId !== importId) return false
  const now = structuresOf(db, scope, change.records.map(({ recordId }) => recordId))
  return change.records.every(({ recordId, before, after }) => before !== null && after !== null && isDeepStrictEqual(now.get(recordId), after))
}

/** Fiches modifiées depuis l'import en place, et différentes de ce qu'il contenait. */
export function countEdited(db: Reader, scope: TreeScope, importId: number): number {
  const rows = db.select({ recordId: changeRecords.recordId, before: changeRecords.before }).from(changeRecords)
    .innerJoin(changes, and(eq(changes.treeId, changeRecords.treeId), eq(changes.id, changeRecords.changeId)))
    .where(and(eq(changeRecords.treeId, scope.treeId), eq(changes.importId, importId))).orderBy(asc(changes.id)).all()
  const first = new Map<number, GedcomStructure | null>()
  for (const { recordId, before } of rows) if (!first.has(recordId)) first.set(recordId, before)
  if (first.size === 0) return 0
  const now = structuresOf(db, scope, [...first.keys()])
  return [...first].filter(([id, before]) => !isDeepStrictEqual(now.get(id) ?? null, before)).length
}

/** Changements d'un arbre, du plus récent au plus ancien. `personId` limite à une personne et à ses unions. */
export function readHistory(db: AppDatabase, scope: TreeScope, { personId, before }: { personId?: number | undefined; before?: number | undefined } = {}): TreeHistory {
  return db.transaction((tx) => {
    const { treeId } = scope
    const touching = (ids: number[]) =>
      tx.select({ id: changeRecords.changeId }).from(changeRecords).where(and(eq(changeRecords.treeId, treeId), inArray(changeRecords.recordId, ids)))
    const unions = personId === undefined ? [] : tx.select({ id: familyMembers.familyId }).from(familyMembers)
      .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.individualId, personId), eq(familyMembers.role, 'partner'))).all().map(({ id }) => id)
    const found = tx.select().from(changes)
      .where(and(
        eq(changes.treeId, treeId),
        before === undefined ? undefined : lt(changes.id, before),
        personId === undefined ? undefined : inArray(changes.id, touching([personId, ...unions])),
      ))
      .orderBy(desc(changes.id)).limit(HISTORY_PAGE + 1).all()
    const page = withRecords(tx, scope, found.slice(0, HISTORY_PAGE))

    const importId = readCurrentImport(tx, scope)?.id ?? 0
    const undoneBy = new Map(page.length === 0 ? [] : tx.select({ id: changes.id, undoes: changes.undoes }).from(changes)
      .where(and(eq(changes.treeId, treeId), inArray(changes.undoes, page.map(({ id }) => id)))).orderBy(asc(changes.id)).all()
      .map(({ id, undoes }) => [undoes, id]))
    const ownerId = tx.select({ id: trees.ownerId }).from(trees).where(eq(trees.id, treeId)).get()?.id
    const authors = [...new Set(page.map(({ authorId }) => authorId))]
    const emails = new Map(authors.length === 0 ? [] : tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, authors)).all().map(({ id, email }) => [id, email]))
    const recordIds = [...new Set(page.flatMap((change) => change.records.map(({ recordId }) => recordId)))]
    const partners = Map.groupBy(
      tx.select({ familyId: familyMembers.familyId, id: familyMembers.individualId }).from(familyMembers)
        .where(and(eq(familyMembers.treeId, treeId), inArray(familyMembers.familyId, recordIds), eq(familyMembers.role, 'partner')))
        .orderBy(asc(familyMembers.position)).all(),
      ({ familyId }) => familyId,
    )

    const stateOf = (change: StoredChange): TreeChange['state'] => {
      if (change.importId !== importId) return 'replaced'
      if (isUndoable(tx, scope, change, importId)) return 'undoable'
      return undoneBy.has(change.id) ? 'undone' : 'covered'
    }
    return {
      hasMore: found.length > HISTORY_PAGE,
      changes: page.map((change) => {
        const email = emails.get(change.authorId)
        const author = change.authorId === scope.userId ? 'me' : change.authorId === ownerId ? 'owner' : 'guest'
        return {
          id: change.id,
          at: change.createdAt,
          author,
          // Un invité n'a pas à connaître l'adresse des autres.
          ...(author === 'guest' && email && isOwner(scope) && { email }),
          records: change.records.map(({ recordId, before: old, after }) => ({
            recordId,
            personIds: (after ?? old)?.tag === 'FAM' ? (partners.get(recordId) ?? []).map(({ id }) => id) : [recordId],
            lines: describeChange(old, after),
          })),
          isUndo: change.undoes !== null,
          state: stateOf(change),
        }
      }),
    }
  })
}
