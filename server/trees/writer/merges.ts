import { isDeepStrictEqual } from 'node:util'
import { and, eq, sql } from 'drizzle-orm'
import { EditError } from '../../../core/edit/edit.ts'
import type { MergeEdit } from '../../../core/merge/merge-people.ts'
import type { AppDatabase } from '../../db/database.ts'
import { cases, checkExceptions, duplicateExceptions, exemptions, type MergedRefs, proposals, readings, shares } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { findRefs, prepareMerge } from '../merges.ts'
import { readCurrentImport, readVersion } from '../queries.ts'
import { type EditOutcome, saveChange } from './records.ts'
import { authorReader, type Writer } from './shared.ts'

/** Remplace une personne par une autre partout où elle est citée hors des fiches. Ce qui a changé depuis reste comme il est. */
export function applyRefs(tx: Writer, { treeId, userId }: TreeScope, refs: MergedRefs): void {
  const authorOf = authorReader(tx, userId)
  for (const { id, before, after } of refs.readings) {
    tx.update(readings).set({ personIds: after }).where(and(eq(readings.treeId, treeId), eq(readings.id, id), eq(readings.personIds, before))).run()
  }
  for (const { id, people, hypotheses } of refs.cases) {
    const isIt = and(eq(cases.treeId, treeId), eq(cases.id, id))
    const known = tx.select({ personIds: cases.personIds, hypotheses: cases.hypotheses }).from(cases).where(isIt).get()
    if (!known) continue
    const next = known.hypotheses.map((one) => {
      const move = hypotheses.find((other) => other.id === one.id && other.before === one.personId)
      return move ? { ...one, personId: move.after } : one
    })
    const personIds = people && isDeepStrictEqual(known.personIds, people.before) ? people.after : known.personIds
    // La nouvelle révision empêche un écran resté ouvert de remettre l'ancienne personne.
    tx.update(cases).set({ personIds, hypotheses: next, revision: sql`${cases.revision} + 1` }).where(isIt).run()
  }
  for (const { id, before, after } of refs.proposals) {
    const isIt = and(eq(proposals.treeId, treeId), eq(proposals.id, id))
    if (isDeepStrictEqual(tx.select({ content: proposals.content }).from(proposals).where(isIt).get()?.content, before)) tx.update(proposals).set({ content: after }).where(isIt).run()
  }
  for (const { id, before, after } of refs.made) tx.update(proposals).set({ madeId: after }).where(and(eq(proposals.treeId, treeId), eq(proposals.id, id), eq(proposals.madeId, before))).run()

  for (const { rule, personIds, print } of refs.checks.removed) {
    tx.delete(checkExceptions).where(and(eq(checkExceptions.treeId, treeId), eq(checkExceptions.rule, rule), eq(checkExceptions.personIds, personIds), eq(checkExceptions.print, print))).run()
  }
  for (const row of refs.checks.added) tx.insert(checkExceptions).values({ ...row, treeId, authorId: authorOf(row.authorId) }).onConflictDoNothing().run()
  for (const { firstId, secondId } of refs.distinct.removed) {
    tx.delete(duplicateExceptions).where(and(eq(duplicateExceptions.treeId, treeId), eq(duplicateExceptions.firstId, firstId), eq(duplicateExceptions.secondId, secondId))).run()
  }
  for (const row of refs.distinct.added) tx.insert(duplicateExceptions).values({ ...row, treeId, authorId: authorOf(row.authorId) }).onConflictDoNothing().run()
  for (const { userId: guestId, before, after } of refs.shares ?? []) {
    tx.update(shares).set({ branchPersonId: after }).where(and(eq(shares.treeId, treeId), eq(shares.userId, guestId), eq(shares.branchPersonId, before))).run()
  }
  for (const { individualId, field } of refs.marks.removed) {
    tx.delete(exemptions).where(and(eq(exemptions.treeId, treeId), eq(exemptions.individualId, individualId), eq(exemptions.field, field))).run()
  }
  for (const row of refs.marks.added) tx.insert(exemptions).values({ ...row, treeId, authorId: authorOf(row.authorId) }).onConflictDoNothing().run()
}

/**
 * Réunit deux fiches de la même personne. Tout ce qui citait la seconde cite la première. « stale » si l'arbre a changé depuis
 * `version`. Lève une EditError si un choix manque, ou si ces deux personnes ne peuvent pas être la même.
 */
export function mergeRecords(db: AppDatabase, scope: TreeScope, version: string, edit: MergeEdit): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (readVersion(tx, scope) !== version) return { state: 'stale' }
      const { records: list, pending } = prepareMerge(tx, scope, edit)
      if (pending.length > 0) throw new EditError('Choisis d’abord ce que tu gardes, là où les deux fiches ne disent pas la même chose.')
      const { keptId, otherId } = edit
      const merged = findRefs(tx, scope, otherId, keptId)
      const changeId = saveChange(tx, scope, importId, list, { merged })
      applyRefs(tx, scope, merged)
      return { state: 'done', changeId, personId: keptId }
    },
    { behavior: 'immediate' },
  )
}
