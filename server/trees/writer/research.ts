import { and, eq, sql } from 'drizzle-orm'
import { type CaseInput, caseProblem } from '../../../core/research/cases.ts'
import { EditError } from '../../../core/edit/edit.ts'
import { type ReadingInput, readingProblem } from '../../../core/research/journal.ts'
import type { AppDatabase } from '../../db/database.ts'
import { cases, proposals, readings } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { findCase, hasIndividual } from '../queries.ts'
import { findRecord } from '../record-store.ts'
import type { Writer } from './shared.ts'

/** Ajoute une lecture au journal, ou corrige celle qui porte ce numéro. Faux si elle n'est plus dans cet arbre. */
export function saveReading(db: AppDatabase, scope: TreeScope, reading: ReadingInput, id?: number): boolean {
  const problem = readingProblem(reading)
  if (problem) throw new EditError(problem)
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      const isIt = and(eq(readings.treeId, treeId), eq(readings.id, id ?? 0))
      const before = id === undefined ? undefined : tx.select({ personIds: readings.personIds }).from(readings).where(isIt).get()
      if (id !== undefined && !before) return false
      // Une personne supprimée depuis reste citée : elle peut revenir.
      if (!reading.personIds.every((one) => before?.personIds.includes(one) || hasIndividual(tx, scope, one))) throw new EditError('Une des personnes cherchées n’est plus dans l’arbre.')
      if (before) tx.update(readings).set({ ...reading }).where(isIt).run()
      else tx.insert(readings).values({ ...reading, treeId, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).run()
      return true
    },
    { behavior: 'immediate' },
  )
}
export const deleteReading = (db: AppDatabase, { treeId }: TreeScope, id: number): boolean =>
  db.delete(readings).where(and(eq(readings.treeId, treeId), eq(readings.id, id))).run().changes > 0

/** Ouvre un dossier d'énigme. Renvoie son numéro. */
export function openCase(db: AppDatabase, scope: TreeScope, input: CaseInput): number {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      checkCase(tx, scope, input)
      const now = Date.now()
      return tx.insert(cases).values({ ...input, treeId, authorId: userId, origin: 'manual', status: 'official', createdAt: now, updatedAt: now }).returning({ id: cases.id }).get().id
    },
    { behavior: 'immediate' },
  )
}
function checkCase(tx: Writer, scope: TreeScope, input: CaseInput, before?: CaseInput): void {
  const problem = caseProblem(input)
  if (problem) throw new EditError(problem)
  // Une personne ou un acte supprimé depuis reste cité : il peut revenir.
  const known = new Set([...(before?.personIds ?? []), ...(before?.hypotheses ?? []).map(({ personId }) => personId)])
  if (![...input.personIds, ...input.hypotheses.map(({ personId }) => personId)].every((id) => id === null || known.has(id) || hasIndividual(tx, scope, id))) throw new EditError('Une des personnes citées n’est plus dans l’arbre.')
  const acts = new Set((before?.clues ?? []).map(({ actId }) => actId))
  if (!input.clues.every(({ actId }) => actId === null || acts.has(actId) || findRecord(tx, scope, actId)?.kind === 'SOUR')) throw new EditError('Un des actes cités n’est plus dans l’arbre.')
  // Un numéro négatif dit qu'une proposition de Claude a été validée : il ne s'invente pas.
  const isKept = (list: readonly { id: number }[], old: readonly { id: number }[] = []) => list.every(({ id }) => id > 0 || old.some((one) => one.id === id))
  if (!isKept(input.hypotheses, before?.hypotheses) || !isKept(input.clues, before?.clues)) throw new EditError('Ce dossier n’est pas valide.')
}
export const writeCase = (tx: Writer, { treeId }: TreeScope, id: number, input: CaseInput) =>
  tx.update(cases).set({ ...pickCase(input), revision: sql`${cases.revision} + 1`, updatedAt: Date.now() }).where(and(eq(cases.treeId, treeId), eq(cases.id, id))).run()
const pickCase = ({ question, state, note, personIds, hypotheses, clues }: CaseInput): CaseInput => ({ question, state, note, personIds, hypotheses, clues })

/** Remplace un dossier, s'il n'a pas changé depuis `revision`. */
export function saveCase(db: AppDatabase, scope: TreeScope, id: number, revision: number, input: CaseInput): 'done' | 'missing' | 'stale' {
  return db.transaction(
    (tx) => {
      const before = findCase(tx, scope, id)
      if (!before) return 'missing'
      if (before.revision !== revision) return 'stale'
      checkCase(tx, scope, input, before)
      writeCase(tx, scope, id, input)
      return 'done'
    },
    { behavior: 'immediate' },
  )
}
/** Supprime un dossier. Les pistes que Claude y proposait encore sont refusées avec lui. */
export function deleteCase(db: AppDatabase, { treeId, userId }: TreeScope, id: number): boolean {
  return db.transaction(
    (tx) => {
      if (tx.delete(cases).where(and(eq(cases.treeId, treeId), eq(cases.id, id))).run().changes === 0) return false
      tx.update(proposals).set({ state: 'refused', refusal: 'Ce dossier a été supprimé.', decidedAt: Date.now(), decidedBy: userId })
        .where(and(eq(proposals.treeId, treeId), eq(proposals.state, 'pending'), sql`json_extract(${proposals.content}, '$.content.caseId') = ${id}`)).run()
      return true
    },
    { behavior: 'immediate' },
  )
}
