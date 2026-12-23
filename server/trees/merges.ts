import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { pairOf } from '../../core/merge/duplicates.ts'
import { EditError } from '../../core/edit/edit.ts'
import { mergePeople, type MergeEdit, type MergePreview, type PeopleMerge } from '../../core/merge/merge-people.ts'
import { replacePerson } from '../../core/proposals/proposals.ts'
import type { AppDatabase } from '../db/database.ts'
import { cases, checkExceptions, duplicateExceptions, exemptions, proposals, readings, shares, type MergedRefs, type RowSwap } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { readRootId, readVersion } from './queries.ts'
import { openRecordStore, type Reader } from './record-store.ts'

/** Préparation d'une fusion de deux fiches. L'écriture est dans writer.ts. */

/** Fiches à écrire. Lève une EditError si ces deux personnes ne peuvent pas être réunies ainsi. */
export function prepareMerge(tx: Reader, scope: TreeScope, edit: MergeEdit): PeopleMerge {
  if (readRootId(tx, scope) === edit.otherId) throw new EditError('Cette personne est l’individu racine de l’arbre : c’est sa fiche qui doit rester.')
  return mergePeople(openRecordStore(tx, scope), edit)
}

/** Ce que disent les deux fiches, et ce qu'il faudra choisir. */
export const readMergePreview = (db: AppDatabase, scope: TreeScope, keptId: number, otherId: number): MergePreview =>
  db.transaction((tx) => ({ version: readVersion(tx, scope) ?? '', rows: prepareMerge(tx, scope, { keptId, otherId, choices: {} }).rows }))

/** Tout ce qui cite une personne hors des fiches, avec ce que cela devient. À lire avant d'écrire la fusion. */
export function findRefs(tx: Reader, { treeId }: TreeScope, from: number, to: number): MergedRefs {
  const move = (ids: readonly number[]) => [...new Set(ids.map((id) => (id === from ? to : id)))]
  const swap = <Row>(own: Row[], change: (row: Row) => Row | null, isKnown: (row: Row) => boolean): RowSwap<Row> => {
    const next = own.flatMap((row) => change(row) ?? [])
    return { removed: own, added: next.filter((row) => !isKnown(row)) }
  }

  const allChecks = tx.select().from(checkExceptions).where(eq(checkExceptions.treeId, treeId)).all()
  const checkKey = ({ rule, personIds, print }: Pick<typeof checkExceptions.$inferSelect, 'rule' | 'personIds' | 'print'>) => JSON.stringify([rule, personIds, print])
  const knownChecks = new Set(allChecks.map(checkKey))
  const allPairs = tx.select().from(duplicateExceptions).where(eq(duplicateExceptions.treeId, treeId)).orderBy(asc(duplicateExceptions.firstId), asc(duplicateExceptions.secondId)).all()
  const knownPairs = new Set(allPairs.map(({ firstId, secondId }) => `${firstId}-${secondId}`))
  const marks = tx.select().from(exemptions).where(and(eq(exemptions.treeId, treeId), inArray(exemptions.individualId, [from, to]))).all()
  const knownMarks = new Set(marks.flatMap(({ individualId, field }) => (individualId === to ? [field] : [])))

  return {
    from,
    to,
    readings: tx.select({ id: readings.id, before: readings.personIds }).from(readings).where(eq(readings.treeId, treeId)).all()
      .flatMap(({ id, before }) => (before.includes(from) ? [{ id, before, after: move(before) }] : [])),
    cases: tx.select({ id: cases.id, personIds: cases.personIds, hypotheses: cases.hypotheses }).from(cases).where(eq(cases.treeId, treeId)).all().flatMap(({ id, personIds, hypotheses }) => {
      const moved = hypotheses.flatMap((one) => (one.personId === from ? [{ id: one.id, before: from, after: to }] : []))
      const people = personIds.includes(from) ? { before: personIds, after: move(personIds) } : null
      return people || moved.length > 0 ? [{ id, people, hypotheses: moved }] : []
    }),
    proposals: tx.select({ id: proposals.id, before: proposals.content }).from(proposals).where(and(eq(proposals.treeId, treeId), sql`instr(${proposals.content}, ${`"id":${from}`}) > 0`)).all().flatMap(({ id, before }) => {
      const after = replacePerson(before, from, to)
      return after === before ? [] : [{ id, before, after }]
    }),
    made: tx.select({ id: proposals.id }).from(proposals).where(and(eq(proposals.treeId, treeId), eq(proposals.madeId, from))).all().map(({ id }) => ({ id, before: from, after: to })),
    checks: swap(allChecks.filter(({ personIds }) => personIds.includes(from)), (row) => {
      const personIds = move(row.personIds)
      return personIds.length === row.personIds.length ? { ...row, personIds } : null
    }, (row) => knownChecks.has(checkKey(row))),
    distinct: swap(allPairs.filter(({ firstId, secondId }) => firstId === from || secondId === from), (row) => {
      const [firstId, secondId = 0] = move([row.firstId, row.secondId]) as [number, number?]
      if (secondId === 0) return null
      const pair = pairOf(firstId, secondId)
      return { ...row, firstId: pair[0], secondId: pair[1] }
    }, ({ firstId, secondId }) => knownPairs.has(`${firstId}-${secondId}`)),
    // Celles de la fiche qui disparaît partent et reviennent avec elle.
    marks: { removed: [], added: marks.flatMap((mark) => (mark.individualId === from && !knownMarks.has(mark.field) ? [{ ...mark, individualId: to }] : [])) },
    shares: tx.select({ userId: shares.userId }).from(shares).where(and(eq(shares.treeId, treeId), eq(shares.branchPersonId, from))).all().map(({ userId }) => ({ userId, before: from, after: to })),
  }
}

/** La même chose à l'envers. */
export function reverseRefs({ from, to, readings, cases, proposals, made, checks, distinct, marks, shares: branches = [] }: MergedRefs): MergedRefs {
  const flip = <T extends { before: unknown; after: unknown }>(list: readonly T[]) => list.map((one) => ({ ...one, before: one.after, after: one.before }))
  const turn = <Row>({ removed, added }: RowSwap<Row>): RowSwap<Row> => ({ removed: added, added: removed })
  return {
    from, to, readings: flip(readings), proposals: flip(proposals), made: flip(made),
    cases: cases.map(({ id, people, hypotheses }) => ({ id, people: people && { before: people.after, after: people.before }, hypotheses: flip(hypotheses) })),
    checks: turn(checks), distinct: turn(distinct), marks: turn(marks), shares: flip(branches),
  }
}
