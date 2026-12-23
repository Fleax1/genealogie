import { mkdirSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { and, asc, count, eq } from 'drizzle-orm'
import { branchOf, type BranchChoice } from '../../core/tree/branch.ts'
import { indexTree } from '../../core/tree/compact.ts'
import { exportFileName, prepareExport, type ExportFormat, type ExportSource } from '../../core/gedcom/export.ts'
import { guestCopy } from '../../core/gedcom/guest-copy.ts'
import { GedcomError } from '../../core/gedcom/model.ts'
import { writeGedcom } from '../../core/gedcom/serialize.ts'
import type { MissingField } from '../../core/research/missing.ts'
import { guestTree } from '../../core/tree/privacy.ts'
import { isOwner } from '../../core/sharing/sharing.ts'
import type { ExportResult } from '../../core/tree/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import { exemptions, mediaFiles, placePositions, records, trees, unreadableLines } from '../db/schema.ts'
import { dataPaths, MEDIA_FOLDER } from '../files.ts'
import { openTree, viewOf, type TreeScope } from '../trees/access.ts'
import { readFullTree } from '../trees/person-queries.ts'
import { readCurrentImport } from '../trees/queries.ts'
import { Shields } from '../trees/shields.ts'
import { writeArchive } from './zip.ts'

export interface ExportRequest {
  dataDir: string
  treeId: number
  userId: string
  /** Ce que l'utilisateur voyait au moment de la demande. */
  view: string
  format: ExportFormat
  branch: BranchChoice
  /** Dossier provisoire du fichier, dans `staging`. */
  folder: string
}
export const EXPORT_FILE = 'export'
/** Place laissée libre sur le disque, que d'autres sites partagent. */
const MIN_FREE_SPACE = 2 * 1024 ** 3

/** Une seule lecture de la base : une modification faite au même moment est dans le fichier en entier, ou pas du tout. */
const read = (db: AppDatabase, scope: TreeScope, choice: BranchChoice) => db.transaction((tx) => {
  const { treeId } = scope
  const current = readCurrentImport(tx, scope)
  const settings = tx.select({ name: trees.name, rootId: trees.rootId }).from(trees).where(eq(trees.id, treeId)).get()
  if (!current || !settings) throw new GedcomError('Cet arbre est encore vide.')
  const shield = new Shields().of(tx, scope)
  const whole = shield || choice.kind !== 'all' ? readFullTree(tx, scope)! : undefined
  const tree = shield ? guestTree(whole!, shield) : whole
  if (shield?.branch?.people.size === 0) throw new GedcomError('Cette branche n’est plus dans l’arbre.')
  const branch = choice.kind === 'all' ? undefined : branchOf(indexTree(tree!), choice)
  if (choice.kind !== 'all' && !branch) throw new GedcomError('Cette personne n’est plus dans l’arbre.')
  const ignored = new Map<number, MissingField[]>()
  for (const { id, field } of tx.select({ id: exemptions.individualId, field: exemptions.field }).from(exemptions)
    .where(and(eq(exemptions.treeId, treeId), eq(exemptions.status, 'official'))).orderBy(asc(exemptions.individualId), asc(exemptions.field)).all()) {
    ignored.set(id, [...(ignored.get(id) ?? []), field])
  }
  const source: ExportSource = {
    // Un brouillon ne sort jamais de l'application.
    records: tx.select({ id: records.id, structure: records.structure }).from(records)
      .where(and(eq(records.treeId, treeId), eq(records.status, 'official'))).orderBy(asc(records.position)).all(),
    media: tx.select({ recordId: mediaFiles.recordId, path: mediaFiles.path, state: mediaFiles.state, storedName: mediaFiles.storedName })
      .from(mediaFiles).where(eq(mediaFiles.treeId, treeId)).orderBy(asc(mediaFiles.recordId), asc(mediaFiles.position)).all(),
    rootId: scope.branch ? scope.branch.personId : settings.rootId,
    ignored,
    places: tx.select({ place: placePositions.place, latitude: placePositions.latitude, longitude: placePositions.longitude, isApproximate: placePositions.isApproximate })
      .from(placePositions).where(and(eq(placePositions.treeId, treeId), eq(placePositions.status, 'official'))).orderBy(asc(placePositions.place)).all(),
  }
  return {
    name: settings.name,
    folder: current.folder,
    branch,
    unreadable: !isOwner(scope) ? 0 : tx.select({ total: count() }).from(unreadableLines).where(eq(unreadableLines.treeId, treeId)).get()?.total ?? 0,
    source: isOwner(scope) ? source : guestCopy(source, shield && { shield, tree: tree! }),
  }
})

/** Prépare le fichier dans son dossier provisoire. Ne change rien à l'arbre. */
export function runExport(db: AppDatabase, { dataDir, treeId, userId, view, format, branch: choice, folder }: ExportRequest, date = new Date()): ExportResult {
  const scope = openTree(db, userId, treeId)
  if (!scope) throw new GedcomError('Cet arbre n’existe plus.')
  if (!scope.canDownload || viewOf(scope) !== view) throw new GedcomError('Ton accès à cet arbre a changé. Recommence.')
  const { name, folder: importFolder, branch, unreadable, source } = read(db, scope, choice)
  const { records: list, files, counts, missing, losses } = prepareExport(source, { format, date, ...(branch && { branch }) })
  const gedcom = Buffer.concat([...writeGedcom(list, format === 'ged551' ? '5.5.1' : '7.0')].map((text) => Buffer.from(text, 'utf8')))

  const paths = dataPaths(dataDir)
  const target = join(paths.staging, folder)
  mkdirSync(target, { recursive: true })
  const media = files.map(({ entry, storedName, isPhoto }) => ({ entry, path: join(isPhoto ? paths.photos(treeId) : join(paths.import(treeId, importFolder), MEDIA_FOLDER), storedName) }))
  const needed = media.reduce((sum, { path }) => sum + statSync(path).size, gedcom.length)
  const { bavail, bsize } = statfsSync(target)
  if (bavail * bsize < needed + MIN_FREE_SPACE) throw new GedcomError('Il n’y a plus assez de place sur le serveur pour préparer ce fichier.')
  const path = join(target, EXPORT_FILE)
  if (format === 'gdz') writeArchive(path, gedcom, media, date)
  else writeFileSync(path, gedcom)
  // Le nom porte le jour en France, pas celui du serveur.
  const day = date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })
  return {
    fileName: exportFileName(name, format, day), size: statSync(path).size,
    counts: format === 'gdz' ? counts : { ...counts, images: 0 }, missing, leftOut: format === 'gdz' ? 0 : counts.images, unreadable, losses,
  }
}
