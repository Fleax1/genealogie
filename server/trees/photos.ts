import { and, asc, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { isPhotoName, PHOTO_FOLDER } from '../../core/edit/photos.ts'
import { imagesOf } from '../../core/proposals/proposals.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import { changeRecords, changes, imports, individuals, mediaFiles, proposals, records, treeSnapshots } from '../db/schema.ts'
import type { TreeFiles } from '../files.ts'
import type { TreeScope } from './access.ts'

/** Lecture des photos ajoutées dans l'application et des portraits. L'écriture est dans writer.ts, la règle dans core/edit/photos.ts. */

type Reader = Pick<AppDatabase, 'select'>

/** Le nom du fichier distingue une photo ajoutée d'une image importée. */
const readPhotoRows = (db: Reader, { treeId }: TreeScope) =>
  db.select({ id: records.id, name: mediaFiles.storedName }).from(mediaFiles)
    .innerJoin(records, and(eq(records.treeId, mediaFiles.treeId), eq(records.id, mediaFiles.recordId)))
    .where(and(eq(mediaFiles.treeId, treeId), sql`length(${mediaFiles.storedName}) > 20`)).all()
    .filter(({ name }) => name !== null && isPhotoName(name))

/** Photos ajoutées : nom du fichier par numéro de fiche. */
export const readPhotoNames = (db: Reader, scope: TreeScope): Map<number, string> => new Map(readPhotoRows(db, scope).map(({ id, name }) => [id, name!]))

/** Fichiers des portraits. */
export const readPortraitNames = (db: Reader, { treeId }: TreeScope): Set<string> =>
  new Set(db.select({ name: individuals.portrait }).from(individuals).where(and(eq(individuals.treeId, treeId), isNotNull(individuals.portrait))).all().map(({ name }) => name!))

/** Enregistrement d'une photo ajoutée. undefined pour une image importée. */
export function findPhoto(db: Reader, { treeId }: TreeScope, xref: string): number | undefined {
  const found = db.select({ id: records.id, name: mediaFiles.storedName }).from(records)
    .leftJoin(mediaFiles, and(eq(mediaFiles.treeId, records.treeId), eq(mediaFiles.recordId, records.id)))
    .where(and(eq(records.treeId, treeId), eq(records.xref, xref))).orderBy(asc(records.position)).limit(1).get()
  return found?.name && isPhotoName(found.name) ? found.id : undefined
}

const CITED = `"${PHOTO_FOLDER}/`
const NAMES = new RegExp(`"${PHOTO_FOLDER}/([0-9]+\\.[a-z]+)"`, 'g')
/** Photos ajoutées que cite un texte JSON. */
export const photosIn = (text: string): string[] => [...text.matchAll(NAMES)].map(([, name]) => name!)

/** Fichiers qu'un arbre garde. Une photo retirée reste tant que son retrait peut s'annuler, ou que l'on peut revenir à un état qui l'avait. */
export function readTreeFiles(db: AppDatabase, treeId: number): TreeFiles {
  const list = db.select({ id: imports.id, folder: imports.folder }).from(imports).where(eq(imports.treeId, treeId)).orderBy(desc(imports.id)).all()
  const previous = db.select({ importId: treeSnapshots.importId, photos: treeSnapshots.photos }).from(treeSnapshots).where(eq(treeSnapshots.treeId, treeId)).get()
  const cites = (column: typeof records.structure | typeof changeRecords.before | typeof changeRecords.after) => sql`instr(${column}, ${CITED}) > 0`
  const now = db.select({ structure: records.structure }).from(records).where(and(eq(records.treeId, treeId), cites(records.structure))).all()
  const past = db.select({ before: changeRecords.before, after: changeRecords.after }).from(changeRecords)
    .innerJoin(changes, and(eq(changes.treeId, changeRecords.treeId), eq(changes.id, changeRecords.changeId)))
    .where(and(eq(changeRecords.treeId, treeId), inArray(changes.importId, [list[0]?.id ?? 0, previous?.importId ?? 0]), or(cites(changeRecords.before), cites(changeRecords.after)))).all()
  // Un acte joint à une proposition attend une décision, ou qu'un refus soit repris.
  const waiting = db.select({ content: proposals.content }).from(proposals).where(and(eq(proposals.treeId, treeId), inArray(proposals.state, ['pending', 'refused']))).all()
    .flatMap(({ content }) => imagesOf(content.content))
  const photos = new Set([...now, ...past].flatMap((row) => photosIn(JSON.stringify(row))).concat(previous?.photos ?? [], waiting))
  return { folders: list.map(({ folder }) => folder), photos, canRestore: previous !== undefined }
}

/** Portraits que cet utilisateur peut voir. Celui d'un défunt est retiré aussi si sa photo parle d'une personne masquée. */
export function readPortraits(db: Reader, { treeId }: TreeScope, shield: Shield | undefined): Map<number, string> {
  const rows = db.select({ id: individuals.id, portrait: individuals.portrait, source: individuals.portraitOf }).from(individuals)
    .where(and(eq(individuals.treeId, treeId), isNotNull(individuals.portrait))).all()
  const isShown = ({ id, source }: (typeof rows)[number]) => !shield || (!shield.hidden.has(id) && source !== null && shield.media.has(source))
  return new Map(rows.filter(isShown).map(({ id, portrait }) => [id, portrait!]))
}
