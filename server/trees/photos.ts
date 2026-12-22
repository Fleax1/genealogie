import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { childOf } from '../../core/gedcom/model.ts'
import { isPhotoName, PHOTO_FOLDER, readAlbum, type Album } from '../../core/photos.ts'
import type { Shield } from '../../core/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import { changeRecords, changes, imports, individuals, mediaFiles, records } from '../db/schema.ts'
import type { TreeFiles } from '../files.ts'
import type { TreeScope } from './access.ts'

/** Lecture des photos ajoutées dans l'application et des portraits. L'écriture est dans writer.ts, la règle dans core/photos.ts. */

type Reader = Pick<AppDatabase, 'select'>

/** Le nom du fichier distingue une photo ajoutée d'une image importée. */
const readPhotoRows = (db: Reader, { treeId }: TreeScope) =>
  db.select({ id: records.id, xref: records.xref, name: mediaFiles.storedName }).from(mediaFiles)
    .innerJoin(records, and(eq(records.treeId, mediaFiles.treeId), eq(records.id, mediaFiles.recordId)))
    .where(and(eq(mediaFiles.treeId, treeId), sql`length(${mediaFiles.storedName}) > 20`)).all()
    .filter(({ name }) => name !== null && isPhotoName(name))

/** Identifiants GEDCOM des photos ajoutées. */
export const readPhotoXrefs = (db: Reader, scope: TreeScope): Set<string> => new Set(readPhotoRows(db, scope).flatMap(({ xref }) => xref ?? []))

/** Enregistrement d'une photo ajoutée. undefined pour une image importée. */
export function findPhoto(db: Reader, { treeId }: TreeScope, xref: string): number | undefined {
  const found = db.select({ id: records.id, name: mediaFiles.storedName }).from(records)
    .leftJoin(mediaFiles, and(eq(mediaFiles.treeId, records.treeId), eq(mediaFiles.recordId, records.id)))
    .where(and(eq(records.treeId, treeId), eq(records.xref, xref))).orderBy(asc(records.position)).limit(1).get()
  return found?.name && isPhotoName(found.name) ? found.id : undefined
}

const CITED = `"${PHOTO_FOLDER}/`
const NAMES = new RegExp(`"${PHOTO_FOLDER}/([0-9]+\\.jpg)"`, 'g')

/** Fichiers qu'un arbre garde. Une photo retirée reste tant que son retrait peut s'annuler, donc jusqu'au prochain import. */
export function readTreeFiles(db: AppDatabase, treeId: number): TreeFiles {
  const list = db.select({ id: imports.id, folder: imports.folder }).from(imports).where(eq(imports.treeId, treeId)).orderBy(desc(imports.id)).all()
  const cites = (column: typeof records.structure | typeof changeRecords.before | typeof changeRecords.after) => sql`instr(${column}, ${CITED}) > 0`
  const now = db.select({ structure: records.structure }).from(records).where(and(eq(records.treeId, treeId), cites(records.structure))).all()
  const past = db.select({ before: changeRecords.before, after: changeRecords.after }).from(changeRecords)
    .innerJoin(changes, and(eq(changes.treeId, changeRecords.treeId), eq(changes.id, changeRecords.changeId)))
    .where(and(eq(changeRecords.treeId, treeId), eq(changes.importId, list[0]?.id ?? 0), or(cites(changeRecords.before), cites(changeRecords.after)))).all()
  const photos = new Set([...now, ...past].flatMap((row) => [...JSON.stringify(row).matchAll(NAMES)].map(([, name]) => name!)))
  return { folders: list.map(({ folder }) => folder), photos }
}

/** Personnes qui ont des photos ajoutées ou un portrait. */
export function readAlbums(db: Reader, scope: TreeScope): { personId: number; album: Album }[] {
  const { treeId } = scope
  const xrefs = readPhotoXrefs(db, scope)
  const rows = db.select({ id: records.id, structure: records.structure }).from(records)
    .innerJoin(individuals, and(eq(individuals.treeId, records.treeId), eq(individuals.id, records.id)))
    .where(and(eq(records.treeId, treeId), or(isNotNull(individuals.portrait), sql`instr(${records.structure}, '"tag":"OBJE"') > 0`)))
    .orderBy(asc(records.position)).all()
  return rows.flatMap(({ id, structure }) => {
    const album = readAlbum(structure, (xref) => xrefs.has(xref))
    return album ? [{ personId: id, album }] : []
  })
}

/** Enregistrements des photos ajoutées, entiers. */
export function readPhotoRecords(db: Reader, scope: TreeScope) {
  const ids = readPhotoRows(db, scope).map(({ id }) => id)
  const found: (typeof records.$inferSelect)[] = []
  // Par paquets : SQLite limite le nombre de valeurs d'une demande.
  for (let from = 0; from < ids.length; from += 500) {
    found.push(...db.select().from(records).where(and(eq(records.treeId, scope.treeId), inArray(records.id, ids.slice(from, from + 500)))).all())
  }
  return found.sort((a, b) => a.position - b.position)
}

/** Nom du premier fichier d'une image, comme l'écrit le GEDCOM : il la retrouve d'un import à l'autre. */
export const readImagePath = (db: Reader, { treeId }: TreeScope, xref: string): string | undefined => {
  const image = db.select({ structure: records.structure }).from(records)
    .where(and(eq(records.treeId, treeId), eq(records.xref, xref), eq(records.kind, 'OBJE'))).orderBy(asc(records.position)).limit(1).get()
  return image && childOf(image.structure, 'FILE')?.payload
}

/** Portraits que cet utilisateur peut voir. Celui d'un défunt est retiré aussi si sa photo parle d'une personne masquée. */
export function readPortraits(db: Reader, { treeId }: TreeScope, shield: Shield | undefined): Map<number, string> {
  const rows = db.select({ id: individuals.id, portrait: individuals.portrait, source: individuals.portraitOf }).from(individuals)
    .where(and(eq(individuals.treeId, treeId), isNotNull(individuals.portrait))).all()
  const isShown = ({ id, source }: (typeof rows)[number]) => !shield || (!shield.living.has(id) && source !== null && shield.media.has(source))
  return new Map(rows.filter(isShown).map(({ id, portrait }) => [id, portrait!]))
}
