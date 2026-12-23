import { and, asc, eq, gt, gte, inArray, isNull, max, sql } from 'drizzle-orm'
import { EditError } from '../../../core/edit/edit.ts'
import type { GedcomStructure } from '../../../core/gedcom/model.ts'
import { associatesOf, type PersonEvent, readRecord } from '../../../core/gedcom/project.ts'
import { isExternalFile } from '../../../core/gedcom/report.ts'
import { photoFiles, readPortrait } from '../../../core/edit/photos.ts'
import { associations, changeRecords, changes, type CopiedPeople, events, exemptions, familyMembers, individuals, type KeptRecord, mediaFiles, type MergedRefs, names, records, trees } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import { findRecord, findXref, linkPrint, memberRank, readFamilyLinks } from '../record-store.ts'
import { authorReader, type Writer } from './shared.ts'

/** Ligne de la table `events` pour un événement lu dans une fiche. */
export const eventRow = (event: PersonEvent) => ({
  tag: event.tag, type: event.type ?? null, value: event.value ?? null, valueKey: event.valueKey ?? null,
  dateRaw: event.dateRaw ?? null, datePhrase: event.datePhrase ?? null, dateKind: event.dateKind ?? null,
  dateMin: event.dateMin ?? null, dateMax: event.dateMax ?? null, placeRaw: event.placeRaw ?? null, place: event.place ?? null, latitude: event.latitude ?? null, longitude: event.longitude ?? null,
  hasProof: event.hasProof ?? false,
})

/** Remplace une fiche et refait sa lecture. Les liens de famille se refont à part. Les images importées ne passent jamais ici. */
function saveRecord(tx: Writer, scope: TreeScope, recordId: number, structure: GedcomStructure): void {
  const { treeId } = scope
  const isRecord = and(eq(records.treeId, treeId), eq(records.id, recordId))
  tx.update(records).set({ structure, xref: structure.xref ?? null }).where(isRecord).run()
  tx.delete(names).where(and(eq(names.treeId, treeId), eq(names.individualId, recordId))).run()
  tx.delete(events).where(and(eq(events.treeId, treeId), eq(events.recordId, recordId))).run()
  tx.delete(associations).where(and(eq(associations.treeId, treeId), eq(associations.recordId, recordId))).run()

  if (structure.tag === 'OBJE') {
    tx.delete(mediaFiles).where(and(eq(mediaFiles.treeId, treeId), eq(mediaFiles.recordId, recordId))).run()
    // Une image copiée d'un autre arbre a pu perdre son fichier : sa fiche dit qu'il manque.
    const photos = new Map(photoFiles(structure).map(({ path, name }) => [path, name]))
    for (const [position, path] of structure.children.flatMap(({ tag, payload }) => (tag === 'FILE' && payload ? [payload] : [])).entries()) {
      const storedName = photos.get(path) ?? null
      tx.insert(mediaFiles).values({ treeId, recordId, position, path, state: storedName !== null ? 'stored' : isExternalFile(path) ? 'external' : 'missing', storedName }).run()
    }
  }
  const reading = readRecord(structure)
  if (structure.tag === 'INDI') {
    const portrait = readPortrait(structure)
    const source = portrait?.source === undefined ? undefined : findXref(tx, scope, portrait.source)
    const portraitOf = source?.kind === 'OBJE' ? source.id : null
    tx.update(individuals).set({ sex: reading.sex ?? null, portrait: portrait?.name ?? null, portraitOf }).where(and(eq(individuals.treeId, treeId), eq(individuals.id, recordId))).run()
  }
  for (const [position, { type = null, raw, given, surname, key }] of reading.names.entries()) {
    tx.insert(names).values({ treeId, individualId: recordId, position, type, raw, given, surname, key }).run()
  }
  for (const [position, event] of reading.events.entries()) tx.insert(events).values({ treeId, recordId, position, ...eventRow(event) }).run()
  for (const xref of associatesOf(structure)) {
    const target = findXref(tx, scope, xref)
    if (target?.kind === 'INDI') tx.insert(associations).values({ treeId, recordId, individualId: target.id }).run()
  }
}

export interface RecordChange {
  recordId: number
  /** null pour une fiche créée. */
  before: GedcomStructure | null
  /** null pour une fiche supprimée. */
  after: GedcomStructure | null
  /** Pour remettre à sa place une fiche supprimée plus tôt. */
  kept?: KeptRecord | null
}

/** Ajoute une fiche, à la fin de l'arbre ou à la place qu'elle avait. */
export function insertRecord(tx: Writer, { treeId, userId }: TreeScope, recordId: number, structure: GedcomStructure, kept: KeptRecord | null | undefined, origin: 'manual' | 'claude'): void {
  const last = tx.select({ position: max(records.position) }).from(records).where(eq(records.treeId, treeId)).get()?.position ?? -1
  const base = kept ?? { position: last + 1, authorId: userId, origin, status: 'official', createdAt: Date.now(), marks: [] }
  const authorOf = authorReader(tx, userId)
  const { marks, authorId, ...row } = base
  tx.insert(records).values({ ...row, id: recordId, treeId, kind: structure.tag, xref: structure.xref ?? null, structure, authorId: authorOf(authorId) }).run()
  if (structure.tag !== 'INDI') return
  tx.insert(individuals).values({ treeId, id: recordId }).run()
  for (const mark of marks) tx.insert(exemptions).values({ ...mark, treeId, individualId: recordId, authorId: authorOf(mark.authorId) }).run()
}

/** Supprime une fiche, avec tout ce qui en est lu. Renvoie de quoi la remettre à sa place. */
function removeRecord(tx: Writer, scope: TreeScope, recordId: number): KeptRecord {
  const { treeId } = scope
  const { position, authorId, origin, status, createdAt } = findRecord(tx, scope, recordId)!
  const marks = tx.select({ field: exemptions.field, authorId: exemptions.authorId, origin: exemptions.origin, status: exemptions.status, createdAt: exemptions.createdAt })
    .from(exemptions).where(and(eq(exemptions.treeId, treeId), eq(exemptions.individualId, recordId))).all()
  tx.delete(records).where(and(eq(records.treeId, treeId), eq(records.id, recordId))).run()
  return { position, authorId, origin, status, createdAt, marks }
}

/** Retire les liens d'une famille et referme leur place. Renvoie les personnes qu'elle reliait. */
function clearMembers(tx: Writer, { treeId }: TreeScope, familyId: number): number[] {
  const isMember = and(eq(familyMembers.treeId, treeId), eq(familyMembers.familyId, familyId))
  const rows = tx.select({ id: familyMembers.individualId, position: familyMembers.position }).from(familyMembers).where(isMember).orderBy(asc(familyMembers.position)).all()
  tx.delete(familyMembers).where(isMember).run()
  // Des rangs qui se suivent se referment d'un coup.
  const runs: { last: number; size: number }[] = []
  for (const { position } of rows) {
    const run = runs.at(-1)
    if (run?.last === position - 1) Object.assign(run, { last: position, size: run.size + 1 })
    else runs.push({ last: position, size: 1 })
  }
  for (const { last, size } of runs.reverse()) {
    tx.update(familyMembers).set({ position: sql`${familyMembers.position} - ${size}` }).where(and(eq(familyMembers.treeId, treeId), gt(familyMembers.position, last))).run()
  }
  return [...new Set(rows.map(({ id }) => id))]
}

/** Relit les liens d'une famille et les range comme le ferait un import. */
function saveMembers(tx: Writer, scope: TreeScope, familyId: number, before: readonly number[]): void {
  const { treeId } = scope
  const links = readFamilyLinks(tx, scope, familyId, before)
  if (links.length === 0) return
  const start = memberRank(tx, scope, familyId)
  tx.update(familyMembers).set({ position: sql`${familyMembers.position} + ${links.length}` }).where(and(eq(familyMembers.treeId, treeId), gte(familyMembers.position, start))).run()
  for (const [rank, { individualId, role, side = null, pedigree = null }] of links.entries()) {
    tx.insert(familyMembers).values({ treeId, familyId, individualId, role, position: start + rank, side, pedigree }).run()
  }
}

/** Familles dont les liens changent avec ces fiches. */
function touchedFamilies(tx: Writer, scope: TreeScope, list: readonly RecordChange[]): Set<number> {
  const found = new Set<number>()
  for (const { recordId, before, after } of list) {
    if (linkPrint(before) === linkPrint(after)) continue
    if ((after ?? before)!.tag === 'FAM') found.add(recordId)
    for (const { tag, pointer } of [...(before?.children ?? []), ...(after?.children ?? [])]) {
      const family = (tag === 'FAMC' || tag === 'FAMS') && pointer !== undefined ? findXref(tx, scope, pointer) : undefined
      if (family?.kind === 'FAM') found.add(family.id)
    }
  }
  return found
}

/** La première personne d'un arbre vide en devient la racine. La racine ne se supprime pas tant qu'il reste quelqu'un d'autre. */
function checkRoot(tx: Writer, { treeId }: TreeScope): void {
  const rootId = tx.select({ rootId: trees.rootId }).from(trees).where(eq(trees.id, treeId)).get()!.rootId
  const people = tx.select({ id: individuals.id }).from(individuals).where(eq(individuals.treeId, treeId)).limit(2).all()
  if (rootId === null) {
    if (people.length === 1) tx.update(trees).set({ rootId: people[0]!.id }).where(eq(trees.id, treeId)).run()
    return
  }
  if (tx.select({ id: individuals.id }).from(individuals).where(and(eq(individuals.treeId, treeId), eq(individuals.id, rootId))).get()) return
  if (people.length > 0) throw new EditError('Cette personne est l’individu racine de l’arbre. Choisis d’abord une autre racine.')
  tx.update(trees).set({ rootId: null }).where(eq(trees.id, treeId)).run()
}

/** Applique un changement et le garde dans l'historique. Renvoie son numéro. */
export function saveChange(tx: Writer, scope: TreeScope, importId: number, list: readonly RecordChange[], { undoes = null, origin = 'manual', proposedBy = null, merged = null, copied = null }: { undoes?: number | null; origin?: 'manual' | 'claude'; proposedBy?: string | null; merged?: MergedRefs | null; copied?: CopiedPeople | null } = {}): number {
  const { treeId, userId } = scope
  const now = Date.now()
  const { id } = tx.insert(changes)
    .values({ treeId, importId, undoes, merged, copied, authorId: userId, proposedBy, origin, status: 'official', createdAt: now })
    .returning({ id: changes.id }).get()

  const members = new Map([...touchedFamilies(tx, scope, list)].map((familyId) => [familyId, clearMembers(tx, scope, familyId)]))
  const removed = new Map<number, KeptRecord>()
  for (const { recordId, after } of list) if (after === null) removed.set(recordId, removeRecord(tx, scope, recordId))
  for (const { recordId, before, after, kept } of list) if (before === null && after !== null) insertRecord(tx, scope, recordId, after, kept, origin)
  // Une fois toutes les fiches en place : l'une peut citer l'autre.
  for (const { recordId, after } of list) if (after !== null) saveRecord(tx, scope, recordId, after)
  const families = members.size === 0 ? [] : tx.select({ id: records.id }).from(records)
    .where(and(eq(records.treeId, treeId), inArray(records.id, [...members.keys()]))).orderBy(asc(records.position)).all()
  for (const family of families) saveMembers(tx, scope, family.id, members.get(family.id)!)
  if (list.some(({ before, after }) => before === null || after === null)) checkRoot(tx, scope)

  for (const { recordId, before, after } of list) {
    tx.insert(changeRecords).values({ treeId, changeId: id, recordId, before, after, kept: removed.get(recordId) ?? null }).run()
  }
  tx.update(trees).set({ updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
  return id
}

export type EditOutcome = { state: 'missing' | 'stale' | 'unchanged' } | { state: 'done'; /** null si l'arbre n'a pas changé : une piste entre dans un dossier. */ changeId: number | null; personId?: number | null; actId?: number }
export const isEmpty = (tx: Writer, { treeId }: TreeScope) => tx.select({ id: individuals.id }).from(individuals).where(eq(individuals.treeId, treeId)).limit(1).get() === undefined
/** Un arbre qui était vide part de la personne choisie. */
export function setFirstRoot(tx: Writer, { treeId }: TreeScope, personId: number | null): void {
  tx.update(trees).set({ rootId: personId }).where(and(eq(trees.id, treeId), isNull(trees.rootId))).run()
}

/** Identifiants que cite une fiche, à tout niveau. */
export const pointersOf = (structure: GedcomStructure | null): string[] => (structure?.children ?? []).flatMap((child) => [...(child.pointer === undefined ? [] : [child.pointer]), ...pointersOf(child)])
