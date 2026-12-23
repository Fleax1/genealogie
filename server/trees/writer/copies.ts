import { and, eq } from 'drizzle-orm'
import type { CopiedFile, CopyInput } from '../../../core/merge/copy-people.ts'
import { EditError } from '../../../core/edit/edit.ts'
import type { AppDatabase } from '../../db/database.ts'
import { type CopiedPeople, individuals, records, trees } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { planCopy } from '../copies.ts'
import { type PersonRef, readStoredLinks } from '../person-links.ts'
import { readCurrentImport, readVersion } from '../queries.ts'
import { clearLinks, insertLink } from './person-links.ts'
import { type EditOutcome, isEmpty, pointersOf, type RecordChange, saveChange, setFirstRoot } from './records.ts'
import type { Writer } from './shared.ts'

/**
 * Copie des personnes d'un arbre vers un autre, avec ce qu'elles citent, et les relie à leurs fiches de départ. L'arbre de
 * départ `from` n'est que lu. `nameFile` : fichiers déjà copiés parmi les photos de l'autre. « stale » si l'un des deux a changé.
 */
export function copyPeople(db: AppDatabase, from: TreeScope, to: TreeScope, input: CopyInput, nameFile: (file: CopiedFile) => string | undefined): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, to)?.id
      if (importId === undefined) return { state: 'missing' }
      if (readVersion(tx, from) !== input.version || readVersion(tx, to) !== input.otherVersion) return { state: 'stale' }
      const { records: list, created, counts, startId, joined, added } = planCopy(tx, from, to, input, nameFile)
      const tags = new Map(list.map(({ recordId, after }) => [recordId, after?.tag]))
      const { name } = tx.select({ name: trees.name }).from(trees).where(eq(trees.id, from.treeId)).get()!
      const docs = created.filter(([, id]) => !['INDI', 'FAM'].includes(tags.get(id)!)).map(([source, id]): [number, number] => [source, id])
      const copied: CopiedPeople = { from: { treeId: from.treeId, name }, counts, startId, docs, links: joined }
      const wasEmpty = isEmpty(tx, to)
      const changeId = saveChange(tx, to, importId, list, { copied })
      for (const [one, other] of joined) clearLinks(tx, one, [other])
      for (const [one, other] of [...joined, ...added]) insertLink(tx, to.userId, one, other, 'same')
      if (wasEmpty) setFirstRoot(tx, to, startId)
      return { state: 'done', changeId, personId: startId }
    },
    { behavior: 'immediate' },
  )
}
/** Ce qu'une copie avait apporté et qui sert ailleurs depuis reste en place : une source reprise par une autre copie, par exemple. */
export function checkCopyUndo(tx: Writer, scope: TreeScope, list: readonly RecordChange[]): readonly RecordChange[] {
  const next = new Map(list.map(({ recordId, after }) => [recordId, after]))
  const removed = new Map(list.flatMap(({ before, after }) => (after === null && before?.xref !== undefined ? [[before.xref, before] as const] : [])))
  // Tout l'arbre est lu une fois : chercher qui cite chaque fiche serait bien plus long.
  const waiting = tx.select({ id: records.id, structure: records.structure }).from(records).where(eq(records.treeId, scope.treeId)).all()
    .flatMap(({ id, structure }) => pointersOf(next.has(id) ? next.get(id)! : structure))
  for (let xref = waiting.pop(); xref !== undefined; xref = waiting.pop()) {
    const record = removed.get(xref)
    if (!record) continue
    if (record.tag === 'INDI' || record.tag === 'FAM') throw new EditError('Une des personnes copiées est citée par une autre fiche depuis. Retire d’abord ce lien.')
    removed.delete(xref)
    waiting.push(...pointersOf(record))
  }
  return list.filter(({ before, after }) => after !== null || before?.xref === undefined || removed.has(before.xref))
}
export const turnCopy = ({ isRemoved, ...copied }: CopiedPeople): CopiedPeople => (isRemoved ? copied : { ...copied, isRemoved: true })
/** Les liens posés par une copie partent avec elle, et reviennent si elle est rétablie. */
export function followCopy(tx: Writer, scope: TreeScope, { links, startId, isRemoved }: CopiedPeople, wasEmpty: boolean): void {
  if (isRemoved) {
    for (const [one, other] of links) clearLinks(tx, one, [other])
    return
  }
  const isThere = ({ treeId, id }: PersonRef) => tx.select({ id: individuals.id }).from(individuals).where(and(eq(individuals.treeId, treeId), eq(individuals.id, id))).get() !== undefined
  for (const [one, other] of links) {
    if (!isThere(one) || !isThere(other)) continue
    clearLinks(tx, one, [other])
    insertLink(tx, scope.userId, one, other, 'same')
  }
  const owners = new Map<string, number>()
  for (const { personId, other, state } of readStoredLinks(tx, scope)) {
    if (state !== 'same') continue
    const key = `${other.treeId}.${other.id}`
    if ((owners.get(key) ?? personId) !== personId) throw new EditError('Une de ces personnes a été copiée ou reliée de nouveau depuis : cette copie ne se rétablit plus.')
    owners.set(key, personId)
  }
  if (wasEmpty) setFirstRoot(tx, scope, startId)
}
