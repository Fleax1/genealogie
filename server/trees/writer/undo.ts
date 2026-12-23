import { and, eq, isNull, sql } from 'drizzle-orm'
import { EditError } from '../../../core/edit/edit.ts'
import { isOwner } from '../../../core/sharing/sharing.ts'
import type { AppDatabase } from '../../db/database.ts'
import { changeRecords, proposals } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { findChange, isUndoable } from '../history.ts'
import { reverseRefs } from '../merges.ts'
import { readCurrentImport } from '../queries.ts'
import { findXref, openRecordStore } from '../record-store.ts'
import { checkCopyUndo, followCopy, turnCopy } from './copies.ts'
import { applyRefs } from './merges.ts'
import { type EditOutcome, isEmpty, pointersOf, type RecordChange, saveChange } from './records.ts'
import type { Writer } from './shared.ts'

/**
 * Une annulation ne laisse aucune fiche citer un acte absent : celui qu'un autre changement a cité depuis, ou supprimé.
 * Un dépôt qui sert encore à d'autres actes reste en place.
 */
function checkUndo(tx: Writer, scope: TreeScope, list: readonly RecordChange[]): readonly RecordChange[] {
  const store = openRecordStore(tx, scope)
  const touched = new Set(list.map(({ recordId }) => recordId))
  const kept = list.filter(({ before, after }) => {
    if (after !== null || before?.xref === undefined || (before.tag !== 'SOUR' && before.tag !== 'REPO')) return true
    if (store.citing(before.xref).every((id) => touched.has(id))) return true
    if (before.tag === 'REPO') return false
    throw new EditError('Cet acte est cité par une autre fiche depuis. Annule d’abord ce changement, ou supprime l’acte.')
  })
  const restored = new Set(list.flatMap(({ after }) => after?.xref ?? []))
  for (const { before, after } of list) {
    const known = new Set(pointersOf(before))
    for (const xref of new Set(pointersOf(after))) {
      if (known.has(xref) || restored.has(xref) || findXref(tx, scope, xref)) continue
      // Un lien vers une fiche absente du fichier importé n'empêche rien. Une fiche supprimée ici, si.
      const isRemoved = tx.select({ id: changeRecords.recordId }).from(changeRecords)
        .where(and(eq(changeRecords.treeId, scope.treeId), isNull(changeRecords.after), sql`json_extract(${changeRecords.before}, '$.xref') = ${xref}`)).limit(1).get()
      if (isRemoved) throw new EditError('Cette version cite une fiche ou un acte supprimé depuis. Annule d’abord sa suppression.')
    }
  }
  return kept
}

/** Annuler la validation d'une proposition la remet en attente. Annuler cette annulation la valide de nouveau. */
function followUndo(tx: Writer, scope: TreeScope, change: NonNullable<ReturnType<typeof findChange>>): void {
  let [origin, isUndone] = [change, true]
  while (origin.undoes !== null) {
    const next = findChange(tx, scope, origin.undoes)
    if (!next) return
    ;[origin, isUndone] = [next, !isUndone]
  }
  if (origin.origin !== 'claude' && origin.proposedBy === null) return
  tx.update(proposals).set({ state: isUndone ? 'pending' : 'accepted' }).where(and(eq(proposals.treeId, scope.treeId), eq(proposals.changeId, origin.id))).run()
}

/** Remet les fiches comme avant un changement. « stale » si l'une d'elles a changé depuis : rien n'est écrit. */
export function undoChange(db: AppDatabase, scope: TreeScope, changeId: number): EditOutcome {
  return db.transaction(
    (tx) => {
      const change = findChange(tx, scope, changeId)
      const importId = readCurrentImport(tx, scope)?.id
      if (!change || importId === undefined) return { state: 'missing' }
      if (!isUndoable(tx, scope, change, importId)) return { state: 'stale' }
      if (change.copied && !isOwner(scope)) throw new EditError('Seul le propriétaire de l’arbre annule ou rétablit une copie.')
      const list = change.records.map(({ recordId, before, after, kept }) => ({ recordId, before: after, after: before, kept }))
      const merged = change.merged && reverseRefs(change.merged)
      const copied = change.copied && turnCopy(change.copied)
      const wasEmpty = isEmpty(tx, scope)
      const undoneBy = saveChange(tx, scope, importId, (copied?.isRemoved ? checkCopyUndo : checkUndo)(tx, scope, list), { undoes: changeId, merged, copied })
      if (copied) followCopy(tx, scope, copied, wasEmpty)
      if (merged) applyRefs(tx, scope, merged)
      followUndo(tx, scope, change)
      return { state: 'done', changeId: undoneBy }
    },
    { behavior: 'immediate' },
  )
}
