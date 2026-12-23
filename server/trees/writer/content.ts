import { and, desc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm'
import type { ManualPlace } from '../../../core/gedcom/app-lines.ts'
import type { GedcomStructure, UnreadableLine } from '../../../core/gedcom/model.ts'
import { type ProjectedTree, projectTree } from '../../../core/gedcom/project.ts'
import type { MissingField } from '../../../core/research/missing.ts'
import { photoFiles, readPortrait } from '../../../core/edit/photos.ts'
import type { ImportReport } from '../../../core/tree/trees.ts'
import type { AppDatabase } from '../../db/database.ts'
import { associations, changes, events, exemptions, familyMembers, importBases, imports, individuals, mediaFiles, names, placePositions, proposals, records, trees, treeSnapshots, unreadableLines } from '../../db/schema.ts'
import type { TreeScope } from '../access.ts'
import type { RecordSource } from '../merge-source.ts'
import { reverseRefs } from '../merges.ts'
import { readCurrentImport } from '../queries.ts'
import { packState, readSnapshot } from '../snapshots.ts'
import { applyRefs } from './merges.ts'
import { eventRow } from './records.ts'
import { authorReader, type Writer } from './shared.ts'

export interface StoredMedia {
  storedName: string
  size: number
}

export interface ImportedState {
  /** Personne racine, pour un premier import. */
  root?: string | undefined
  ignored: ReadonlyMap<string, readonly MissingField[]>
  /** Lieux placés à la main, pour un premier import. */
  places: readonly ManualPlace[]
}

/** Une fiche à écrire. `source` manque pour ce qui vient du fichier importé. */
interface TreeRow {
  /** null pour une fiche nouvelle. */
  id: number | null
  source?: RecordSource | undefined
}

export interface TreeContent {
  tree: ProjectedTree
  unreadable: readonly UnreadableLine[]
  /** Numéro et origine de chaque fiche de `tree`, dans le même ordre. */
  rows: readonly TreeRow[]
  /** Ce que le fichier dit d'une fiche quand l'arbre dit autre chose. `rank` : sa place dans `tree`, absente si elle n'y est pas. */
  bases: readonly { rank?: number; id: number | null; structure: GedcomStructure | null }[]
  rootId: number | null
  /** Fichiers extraits, par nom d'entrée dans l'archive. */
  media: ReadonlyMap<string, StoredMedia>
  /** Images déjà en place que l'archive n'a pas, par clé de fiche et chemin. */
  carried: ReadonlyMap<string, StoredMedia>
  /** Fichiers présents dans le dossier des photos de l'arbre. */
  photos: ReadonlySet<string>
  /** Réglages repris d'un fichier exporté par l'application. Les clés sont celles des enregistrements. */
  state: ImportedState
  import: { folder: string; fileName: string; fileHash: string; report: ImportReport }
}

export const carriedKey = (key: string, path: string) => `${key} ${path}`

/** Efface les fiches d'un arbre et écrit celles-ci à la place, avec tout ce qui s'y lit. Renvoie le numéro de chacune. */
function fillTree(tx: Writer, { treeId, userId }: TreeScope, tree: ProjectedTree, rows: readonly TreeRow[], photos: ReadonlySet<string>, now: number, onProgress: (done: number, total: number) => void): Map<string, number> {
  const total = tree.records.length + tree.individuals.length + tree.families.length
  let done = 0
  const advance = () => {
    if (++done % 1000 === 0 || done === total) onProgress(done, total)
  }
  tx.delete(records).where(eq(records.treeId, treeId)).run()
  tx.delete(unreadableLines).where(eq(unreadableLines.treeId, treeId)).run()
  tx.delete(importBases).where(eq(importBases.treeId, treeId)).run()

  const value = sql.placeholder
  const insertRecord = tx
    .insert(records)
    .values({
      id: value('id'), treeId, kind: value('kind'), xref: value('xref'), position: value('position'), structure: value('structure'),
      authorId: value('authorId'), origin: value('origin'), status: value('status'), createdAt: value('createdAt'),
    })
    .prepare()
  const insertIndividual = tx.insert(individuals).values({ treeId, id: value('id'), sex: value('sex'), portrait: value('portrait'), portraitOf: value('portraitOf') }).prepare()
  const insertName = tx
    .insert(names)
    .values({
      treeId, individualId: value('individualId'), position: value('position'), type: value('type'), raw: value('raw'),
      given: value('given'), surname: value('surname'), key: value('key'),
    })
    .prepare()
  const insertEvent = tx
    .insert(events)
    .values({
      treeId, recordId: value('recordId'), position: value('position'), tag: value('tag'), type: value('type'),
      value: value('value'), valueKey: value('valueKey'), dateRaw: value('dateRaw'), datePhrase: value('datePhrase'),
      dateKind: value('dateKind'), dateMin: value('dateMin'), dateMax: value('dateMax'),
      placeRaw: value('placeRaw'), place: value('place'), latitude: value('latitude'), longitude: value('longitude'), hasProof: value('hasProof'),
    })
    .prepare()
  const insertMember = tx
    .insert(familyMembers)
    .values({
      treeId, familyId: value('familyId'), individualId: value('individualId'), role: value('role'),
      position: value('position'), side: value('side'), pedigree: value('pedigree'),
    })
    .prepare()

  const ids = new Map<string, number>()
  const idOf = (key: string) => {
    const id = ids.get(key)
    if (id === undefined) throw new Error('Lien vers un enregistrement absent')
    return id
  }
  const authorOf = authorReader(tx, userId)
  const byImport: RecordSource = { authorId: userId, origin: 'import', status: 'official', createdAt: now }
  /** Première image de chaque identifiant : un portrait cite celle d'où il vient. */
  const images = new Map<string, number>()
  const portraits = new Map<string, NonNullable<ReturnType<typeof readPortrait>>>()
  // SQLite ne redonne jamais un numéro déjà servi : un nouvel identifiant ne prend pas la place d'un ancien.
  for (const [position, { key, kind, xref = null, structure }] of tree.records.entries()) {
    const { id, source = byImport } = rows[position]!
    const { authorId, origin, status, createdAt } = source
    const { lastInsertRowid } = insertRecord.run({ id, kind, xref, position, structure, authorId: authorOf(authorId), origin, status, createdAt })
    ids.set(key, Number(lastInsertRowid))
    if (kind === 'OBJE' && xref !== null && !images.has(xref)) images.set(xref, Number(lastInsertRowid))
    const portrait = kind === 'INDI' ? readPortrait(structure) : undefined
    if (portrait && photos.has(portrait.name)) portraits.set(key, portrait)
    advance()
  }

  const saveEvents = (recordId: number, list: ProjectedTree['families'][number]['events']) =>
    list.forEach((event, position) =>
      insertEvent.run({ recordId, position, ...eventRow(event) }),
    )
  for (const individual of tree.individuals) {
    const id = idOf(individual.key)
    const portrait = portraits.get(individual.key)
    insertIndividual.run({ id, sex: individual.sex ?? null, portrait: portrait?.name ?? null, portraitOf: images.get(portrait?.source ?? '') ?? null })
    individual.names.forEach(({ type = null, raw, given, surname, key }, position) =>
      insertName.run({ individualId: id, position, type, raw, given, surname, key }),
    )
    saveEvents(id, individual.events)
    advance()
  }
  for (const family of tree.families) {
    saveEvents(idOf(family.key), family.events)
    advance()
  }
  tree.links.forEach(({ family, individual, role, side = null, pedigree = null }, position) =>
    insertMember.run({ familyId: idOf(family), individualId: idOf(individual), role, position, side, pedigree }),
  )
  for (const { record, individual } of tree.associations) {
    tx.insert(associations).values({ treeId, recordId: idOf(record), individualId: idOf(individual) }).run()
  }
  return ids
}

/** Reprend les réglages d'un fichier exporté par l'application. Ceux d'une personne déjà dans l'arbre ne changent pas. Renvoie la racine. */
function restoreState(tx: Writer, { treeId, userId }: TreeScope, { state, tree, rows, rootId }: TreeContent, ids: ReadonlyMap<string, number>, now: number): number | null {
  const { root, ignored, places } = state
  const base = { treeId, authorId: userId, origin: 'import', status: 'official', createdAt: now } as const
  const isKept = new Set(tree.records.filter((_, rank) => rows[rank]!.id !== null).map(({ key }) => key))
  const people = new Map(tree.individuals.map(({ key }) => [key, ids.get(key)!]))
  for (const [key, fields] of ignored) {
    const individualId = isKept.has(key) ? undefined : people.get(key)
    if (individualId !== undefined) for (const field of new Set(fields)) tx.insert(exemptions).values({ ...base, individualId, field }).run()
  }
  const cited = new Set(tx.select({ place: events.place }).from(events).where(eq(events.treeId, treeId)).groupBy(events.place).all().map(({ place }) => place))
  for (const { place, latitude, longitude, isApproximate } of places) {
    if (cited.has(place)) tx.insert(placePositions).values({ ...base, place, latitude, longitude, isApproximate }).onConflictDoNothing().run()
  }
  return rootId ?? (root === undefined ? null : (people.get(root) ?? null))
}

/** Remplace tout le contenu d'un arbre, en une seule transaction. L'état d'avant reste à part : on peut y revenir jusqu'au prochain import. */
export function replaceTreeContent(
  db: AppDatabase,
  scope: TreeScope,
  content: TreeContent,
  onProgress: (done: number, total: number) => void = () => {},
): void {
  const { treeId, userId } = scope
  const { tree, rows, media, carried, photos } = content
  const now = Date.now()

  db.transaction(
    (tx) => {
      const before = readCurrentImport(tx, scope)
      if (before) {
        const snapshot = { importId: before.id, ...packState(tx, scope), createdAt: now }
        tx.insert(treeSnapshots).values({ treeId, ...snapshot }).onConflictDoUpdate({ target: treeSnapshots.treeId, set: snapshot }).run()
      }
      // Effacées avec les anciennes fiches, elles reviennent sur les personnes retrouvées.
      const marks = tx.select().from(exemptions).where(eq(exemptions.treeId, treeId)).all()
      const ids = fillTree(tx, scope, tree, rows, photos, now, onProgress)
      const people = new Set(tree.individuals.map(({ key }) => ids.get(key)!))
      for (const mark of marks) if (people.has(mark.individualId)) tx.insert(exemptions).values(mark).run()
      const photoOf = new Map(tree.records.flatMap(({ key, structure }) => (structure.tag === 'OBJE' ? photoFiles(structure).map(({ path, name }): [string, string] => [carriedKey(key, path), name]) : [])))
      for (const { record, position, path, archivePath } of tree.media) {
        const photo = photoOf.get(carriedKey(record, path))
        const stored = photo !== undefined && photos.has(photo) ? { storedName: photo } : (carried.get(carriedKey(record, path)) ?? (archivePath === undefined ? undefined : media.get(archivePath)))
        const state = stored ? 'stored' : archivePath === undefined ? 'external' : 'missing'
        tx.insert(mediaFiles).values({ treeId, recordId: ids.get(record)!, position, path, state, ...stored }).run()
      }
      const rootId = restoreState(tx, scope, content, ids, now)
      for (const { rank, id, structure } of content.bases) {
        const recordId = rank === undefined ? (id ?? reserveId(tx, scope)) : ids.get(tree.records[rank]!.key)!
        tx.insert(importBases).values({ treeId, recordId, structure }).run()
      }
      for (const { line, text } of content.unreadable) tx.insert(unreadableLines).values({ treeId, line, text }).run()

      tx.insert(imports).values({ treeId, ...content.import, authorId: userId, createdAt: content.import.report.importedAt }).run()
      tx.update(trees).set({ rootId, updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
    },
    { behavior: 'immediate' },
  )
}

/** Numéro qui ne servira à aucune autre fiche. */
function reserveId(tx: Writer, { treeId, userId }: TreeScope): number {
  const { id } = tx.insert(records)
    .values({ treeId, kind: 'NOTE', position: -1, structure: { tag: 'NOTE', children: [], line: 0, lineCount: 0 }, authorId: userId, origin: 'import', status: 'official', createdAt: 0 })
    .returning({ id: records.id }).get()
  tx.delete(records).where(and(eq(records.treeId, treeId), eq(records.id, id))).run()
  return id
}

/**
 * Remet un arbre comme il était avant son dernier réimport. Les modifications faites depuis sont effacées, celles d'avant
 * s'annulent de nouveau. Faux s'il n'y a pas d'état à reprendre.
 */
export function restoreTree(db: AppDatabase, scope: TreeScope, photos: ReadonlySet<string>, onProgress: (done: number, total: number) => void = () => {}): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      const snapshot = readSnapshot(tx, scope)
      if (!snapshot) return false
      const { importId, state } = snapshot
      const now = Date.now()
      const authorOf = authorReader(tx, userId)
      const tree = projectTree({ records: state.records.map(({ structure }) => structure) })
      fillTree(tx, scope, tree, state.records.map(({ id, authorId, origin, status, createdAt }) => ({ id, source: { authorId, origin, status, createdAt } })), photos, now, onProgress)
      for (const mark of state.exemptions) tx.insert(exemptions).values({ ...mark, treeId, authorId: authorOf(mark.authorId) }).run()
      for (const { recordId, position, path, state: fileState, storedName, size } of state.media) {
        tx.insert(mediaFiles).values({ treeId, recordId, position, path, state: fileState, storedName, size }).run()
      }
      for (const { recordId, structure } of state.bases) tx.insert(importBases).values({ treeId, recordId, structure }).run()
      for (const { line, text } of state.unreadable) tx.insert(unreadableLines).values({ treeId, line, text }).run()
      // Une fusion faite depuis est défaite, dans l'ordre inverse. Les informations ignorées viennent de l'état repris.
      const merges = tx.select({ merged: changes.merged }).from(changes)
        .where(and(eq(changes.treeId, treeId), gt(changes.importId, importId), isNotNull(changes.merged))).orderBy(desc(changes.id)).all()
      for (const { merged } of merges) if (merged) applyRefs(tx, scope, { ...reverseRefs(merged), marks: { removed: [], added: [] } })
      const forgotten = tx.select({ id: changes.id }).from(changes).where(and(eq(changes.treeId, treeId), gt(changes.importId, importId)))
      // Leur validation est effacée avec elles.
      const isForgotten = and(eq(proposals.treeId, treeId), inArray(proposals.changeId, forgotten))
      tx.update(proposals).set({ state: 'pending' }).where(and(isForgotten, eq(proposals.state, 'accepted'))).run()
      tx.update(proposals).set({ changeId: null, madeId: null }).where(isForgotten).run()
      tx.delete(changes).where(and(eq(changes.treeId, treeId), gt(changes.importId, importId))).run()
      tx.delete(imports).where(and(eq(imports.treeId, treeId), gt(imports.id, importId))).run()
      tx.delete(treeSnapshots).where(eq(treeSnapshots.treeId, treeId)).run()
      tx.update(trees).set({ rootId: state.rootId, updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
      return true
    },
    { behavior: 'immediate' },
  )
}
