import { and, asc, eq } from 'drizzle-orm'
import { indexTree } from '../../core/tree/compact.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { isSame } from '../../core/merge/merge-record.ts'
import type { MergeSource, PlacedRecord } from '../../core/merge/merge-tree.ts'
import { PORTRAIT_TAG, withoutPhotos } from '../../core/edit/photos.ts'
import { livingPeople } from '../../core/tree/privacy.ts'
import type { AppDatabase } from '../db/database.ts'
import { changeRecords, changes, importBases, mediaFiles, records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { readFullTree } from './person-queries.ts'
import { readMarkedIds, readRootId, readSoughtIds } from './queries.ts'
import { today } from './shields.ts'
import { readRecordPages } from './snapshots.ts'

/** Auteur, origine et date d'une fiche : un import les garde pour ce qui a été saisi dans l'application. */
export type RecordSource = Pick<typeof records.$inferSelect, 'authorId' | 'origin' | 'status' | 'createdAt'>

export interface CurrentTree {
  source: Omit<MergeSource, 'file'>
  /** Origine des fiches en place, par numéro. */
  sources: Map<number, RecordSource>
  /** Images importées qui sont sur le disque. */
  images: { recordId: number; path: string; storedName: string; size: number }[]
}

/**
 * L'arbre en place, avec ce que le fichier précédent disait de chaque fiche. Un arbre importé avant que cette version soit
 * gardée la retrouve dans son historique : c'est ce que contenait la fiche avant sa première modification. `file` : fiches du nouveau fichier.
 */
export function readCurrentTree(db: AppDatabase, scope: TreeScope, importId: number, photoNames: ReadonlyMap<number, string>, file: readonly GedcomStructure[]): CurrentTree {
  const { treeId } = scope
  // Une fiche identique à celle du fichier la partage : un gros arbre ne tient pas deux fois en mémoire.
  const byXref = new Map(file.map((one) => [one.xref, one]))
  const share = (one: GedcomStructure) => {
    const other = byXref.get(one.xref)
    return other && other.xref === one.xref && isSame(one, other) ? other : one
  }
  const rows = [...readRecordPages(db, scope)].flatMap((page) => page.map(({ text, ...row }) => ({ ...row, structure: share(JSON.parse(text) as GedcomStructure) })))
    .sort((a, b) => a.position - b.position || a.id - b.id)
  const known = new Map(db.select().from(importBases).where(eq(importBases.treeId, treeId)).all().map(({ recordId, structure }) => [recordId, structure && share(structure)]))
  const first = new Map<number, GedcomStructure | null>()
  const photoXrefs = new Set(rows.flatMap(({ id, xref }) => (photoNames.has(id) && xref !== null ? [xref] : [])))
  const past = db.select({ recordId: changeRecords.recordId, before: changeRecords.before, after: changeRecords.after }).from(changeRecords)
    .innerJoin(changes, and(eq(changes.treeId, changeRecords.treeId), eq(changes.id, changeRecords.changeId)))
    .where(and(eq(changeRecords.treeId, treeId), eq(changes.importId, importId))).orderBy(asc(changes.id)).all()
  for (const { recordId, before, after } of past) {
    if (!first.has(recordId)) first.set(recordId, before)
    // Seule une photo ajoutée est un enregistrement OBJE de l'historique.
    const { tag, xref } = (before ?? after)!
    if (tag === 'OBJE' && xref !== undefined) photoXrefs.add(xref)
  }

  // Avant ce lot, un import remettait les photos sur les fiches sans noter que le fichier ne les avait pas.
  const isAdded = ({ tag, pointer }: GedcomStructure) => tag === PORTRAIT_TAG || (tag === 'OBJE' && pointer !== undefined && photoXrefs.has(pointer))
  const plain = (one: GedcomStructure | null) => (one?.tag === 'INDI' && one.children.some(isAdded) ? withoutPhotos(one, (xref) => photoXrefs.has(xref)) : one)
  const baseOf = (id: number, isManual: boolean, structure: GedcomStructure | null) => {
    const base = known.get(id)
    if (base !== undefined) return base
    const before = first.get(id)
    return plain(before === undefined ? (isManual ? null : structure) : before)
  }
  const placed: PlacedRecord[] = rows.map(({ id, structure, origin }) => ({ id, base: baseOf(id, origin !== 'import', structure), mine: structure }))
  const present = new Set(rows.map(({ id }) => id))
  for (const id of new Set([...known.keys(), ...first.keys()])) {
    const base = present.has(id) ? null : baseOf(id, true, null)
    if (base) placed.push({ id, base, mine: null })
  }

  const people = rows.filter(({ kind }) => kind === 'INDI')
  let living: ReadonlySet<number> | undefined
  return {
    source: {
      records: placed,
      rootId: readRootId(db, scope),
      marked: new Set(readMarkedIds(db, scope)),
      sought: new Set(readSoughtIds(db, scope)),
      pictured: new Set(people.filter(({ structure }) => structure.children.some(isAdded)).map(({ id }) => id)),
      photos: new Set(photoNames.keys()),
      isLiving(id) {
        living ??= livingPeople(indexTree(readFullTree(db, scope)!), today())
        return living.has(id)
      },
    },
    sources: new Map(rows.map(({ id, authorId, origin, status, createdAt }) => [id, { authorId, origin, status, createdAt }])),
    images: db.select().from(mediaFiles).where(and(eq(mediaFiles.treeId, treeId), eq(mediaFiles.state, 'stored'))).all()
      .flatMap(({ recordId, path, storedName, size }) => (photoNames.has(recordId) || storedName === null ? [] : [{ recordId, path, storedName, size: size ?? 0 }])),
  }
}
