import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm'
import { describeActChange, describeChange, type ChangedRecord, type TreeChange, type TreeHistory } from '../../core/edit/changes.ts'
import { childOf, type GedcomStructure } from '../../core/gedcom/model.ts'
import { readName } from '../../core/gedcom/project.ts'
import { noteText } from '../../core/tree/person-details.ts'
import { displayName } from '../../core/text/names.ts'
import type { RecordDraft } from '../../core/edit/relatives.ts'
import { isOwner } from '../../core/sharing/sharing.ts'
import type { AppDatabase } from '../db/database.ts'
import { changeRecords, changes, familyMembers, records, trees, users } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { readCurrentImport } from './queries.ts'

/** Lecture de l'historique d'un arbre. Il cite tout, personnes vivantes comprises : core/sharing/sharing.ts, `canModify`, dit qui le lit. */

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
  return change.records.every(({ recordId, after }) => isDeepStrictEqual(now.get(recordId) ?? null, after))
}

interface Cited {
  id: number
  name: string
}
const LINKS = ['HUSB', 'WIFE', 'CHIL', 'ASSO', 'SOUR', 'REPO', 'SNOTE']
/** Fiches qu'un lien peut nommer. */
const NAMED = ['INDI', 'SOUR', 'REPO', 'SNOTE']
const actTitleOf = (source: GedcomStructure) => childOf(source, 'TITL')?.payload ?? childOf(source, 'ABBR')?.payload ?? 'Acte sans titre'
const nameOf = (person: GedcomStructure) => {
  if (person.tag === 'SOUR') return actTitleOf(person)
  if (person.tag === 'SNOTE') return noteText(person)
  if (person.tag === 'REPO') return childOf(person, 'NAME')?.payload ?? 'Dépôt sans nom'
  const name = childOf(person, 'NAME')
  return displayName(name && readName(name))
}

/**
 * Personnes, actes, dépôts et notes partagées que citent ces changements, par changement puis par identifiant. Une personne supprimée depuis garde le nom
 * qu'elle avait : un lien de famille s'écrit des deux côtés, sa fiche est donc dans le même changement.
 */
function readCitedPeople(tx: Reader, { treeId }: TreeScope, page: readonly Pick<StoredChange, 'id' | 'records'>[]): Map<number, Map<string, Cited>> {
  const linksOf = (one: GedcomStructure | null): string[] =>
    (one?.children ?? []).flatMap((child) => [...(LINKS.includes(child.tag) && child.pointer ? [child.pointer] : []), ...linksOf(child)])
  const cited = [...new Set(page.flatMap((change) => change.records.flatMap(({ before, after }) => [...linksOf(before), ...linksOf(after)])))]
  const present = new Map<string, Cited>()
  // Par paquets : SQLite limite le nombre de valeurs d'une demande.
  for (let from = 0; from < cited.length; from += 500) {
    const rows = tx.select({ id: records.id, xref: records.xref, structure: records.structure }).from(records)
      .where(and(eq(records.treeId, treeId), inArray(records.kind, NAMED), inArray(records.xref, cited.slice(from, from + 500)))).orderBy(asc(records.position)).all()
    for (const { id, xref, structure } of rows) if (!present.has(xref!)) present.set(xref!, { id, name: nameOf(structure) })
  }
  return new Map(page.map((change) => {
    const own = new Map(present)
    for (const { recordId, before, after } of change.records) {
      const record = after ?? before
      if (record && NAMED.includes(record.tag) && record.xref && !own.has(record.xref)) own.set(record.xref, { id: recordId, name: nameOf(record) })
    }
    return [change.id, own]
  }))
}

/** Une fiche touchée, en français. Rien si seul le lien vers une famille y a changé : la famille le dit déjà. */
function describeRecord({ changeId, recordId, before, after }: StoredChange['records'][number], people: ReadonlyMap<number, ReadonlyMap<string, Cited>>, merged: StoredChange['merged'] = null): ChangedRecord[] {
  const record = (after ?? before)!
  // La fiche qui les cite dit déjà quelle photo, quelle note ou quel dépôt est ajouté ou retiré.
  if (record.tag === 'OBJE' || record.tag === 'SNOTE' || record.tag === 'REPO') return []
  const known = people.get(changeId)!
  if (record.tag === 'SOUR') {
    const act = { recordId, personIds: [], names: {}, act: actTitleOf(record) }
    if (!after) return [{ ...act, lines: [], fate: 'removed' }]
    return [{ ...act, lines: describeActChange(before, after, (pointer) => known.get(pointer)?.name), ...(!before && { fate: 'added' as const }) }]
  }
  const isPerson = record.tag === 'INDI'
  if (!after && merged?.from === recordId) {
    const into = [...known.values()].find(({ id }) => id === merged.to)
    return [{ recordId, lines: [], personIds: [recordId], fate: 'merged', into: merged.to, names: { [recordId]: nameOf(record), ...(into && { [into.id]: into.name }) } }]
  }
  const fate = isPerson && !before ? 'added' : isPerson && !after ? 'removed' : undefined
  const lines = fate === 'removed' ? [] : describeChange(before, after, (pointer) => known.get(pointer)?.name)
  if (!fate && lines.length === 0) return []
  const membersOf = (tags: readonly string[]) => record.children.flatMap(({ tag, pointer }) => (pointer && tags.includes(tag) ? (known.get(pointer) ?? []) : []))
  const partners = membersOf(['HUSB', 'WIFE'])
  const shown = isPerson ? [{ id: recordId, name: nameOf(record) }] : partners.length > 0 ? partners : membersOf(['CHIL'])
  return [{
    recordId, lines, personIds: [...new Set(shown.map(({ id }) => id))],
    ...(fate && { fate }), names: Object.fromEntries(shown.map(({ id, name }) => [id, name])),
  }]
}

/** Ce que ces fiches changeraient, sans rien écrire. `around` : fiches pas encore dans l'arbre qu'elles citent. */
export function describeDrafts(tx: Reader, scope: TreeScope, list: readonly RecordDraft[], around: readonly RecordDraft[]): ChangedRecord[] {
  const drafts = (some: readonly RecordDraft[]) => some.map((one) => ({ ...one, treeId: scope.treeId, changeId: 0, kept: null }))
  const people = readCitedPeople(tx, scope, [{ id: 0, records: drafts([...list, ...around]) }])
  return drafts(list).flatMap((record) => describeRecord(record, people))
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
    const authors = [...new Set(page.flatMap(({ authorId, proposedBy }) => [authorId, ...(proposedBy === null ? [] : [proposedBy])]))]
    const emails = new Map(authors.length === 0 ? [] : tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, authors)).all().map(({ id, email }) => [id, email]))
    const people = readCitedPeople(tx, scope, page.filter(({ copied }) => !copied))

    const stateOf = (change: StoredChange): TreeChange['state'] => {
      if (change.importId !== importId) return 'replaced'
      if (isUndoable(tx, scope, change, importId)) return change.copied && !isOwner(scope) ? 'locked' : 'undoable'
      return undoneBy.has(change.id) ? 'undone' : 'covered'
    }
    return {
      hasMore: found.length > HISTORY_PAGE,
      changes: page.map((change) => {
        const email = emails.get(change.authorId)
        const guest = change.proposedBy === null || !isOwner(scope) ? undefined : emails.get(change.proposedBy)
        const author = change.authorId === scope.userId ? 'me' : change.authorId === ownerId ? 'owner' : 'guest'
        return {
          id: change.id,
          at: change.createdAt,
          author,
          // Un invité n'a pas à connaître l'adresse des autres.
          ...(author === 'guest' && email && isOwner(scope) && { email }),
          records: change.copied ? [] : change.records.flatMap((record) => describeRecord(record, people, change.merged)),
          ...(change.copied && { copy: { counts: change.copied.counts, ...(isOwner(scope) && { from: change.copied.from.name }), ...(change.copied.isRemoved && { isRemoved: true as const }) } }),
          isUndo: change.undoes !== null,
          ...(change.origin === 'claude' && { isFromClaude: true as const }),
          ...(change.proposedBy !== null && { proposedBy: { ...(change.proposedBy === scope.userId && { isMine: true as const }), ...(guest && { email: guest }) } }),
          state: stateOf(change),
        }
      }),
    }
  })
}
