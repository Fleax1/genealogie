import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { and, asc, count, desc, eq, isNotNull } from 'drizzle-orm'
import { isPhotoName } from '../../core/edit/photos.ts'
import type { AppDatabase } from '../db/database.ts'
import { imports, individuals, mediaFiles, records, trees } from '../db/schema.ts'
import { dataPaths, KEPT_SOURCE_FILES, MEDIA_FOLDER, SOURCE_FILE } from '../files.ts'

export const MANIFEST = 'inventaire.json'

/** Inventaire joint à chaque sauvegarde. Il ne contient que des nombres. */
export interface Manifest {
  version: 1
  createdAt: number
  trees: TreeCounts[]
}
export interface TreeCounts {
  id: number
  individuals: number
  families: number
  sources: number
  media: number
  /** Images et autres fichiers présents dans le dossier de l'arbre. */
  files: number
  fileBytes: number
}

/** Un fichier que la base annonce n'est pas dans le dossier. */
export class IncompleteContents extends Error {}

/** Dossiers d'import que la base annonce, arbre par arbre, du plus récent au plus ancien. */
export function listImportFolders(db: AppDatabase): { treeId: number; folders: string[] }[] {
  const rows = db.select({ treeId: imports.treeId, folder: imports.folder }).from(imports).orderBy(asc(imports.treeId), desc(imports.id)).all()
  return [...Map.groupBy(rows, ({ treeId }) => treeId)].map(([treeId, list]) => ({
    treeId,
    folders: list.slice(0, KEPT_SOURCE_FILES).map(({ folder }) => folder),
  }))
}

/** Compte le contenu d'un dossier de données et vérifie que tous ses fichiers sont là. */
export function countContents(db: AppDatabase, folder: string): TreeCounts[] {
  const paths = dataPaths(folder)
  const folders = new Map(listImportFolders(db).map((one) => [one.treeId, one.folders]))
  return db.select({ id: trees.id }).from(trees).orderBy(asc(trees.id)).all().map(({ id }) => {
    const kinds = new Map(
      db.select({ kind: records.kind, total: count() }).from(records).where(eq(records.treeId, id)).groupBy(records.kind).all()
        .map(({ kind, total }) => [kind, total]),
    )
    const [current, ...older] = folders.get(id) ?? []
    for (const one of current ? [current, ...older] : []) {
      if (!existsSync(join(paths.import(id, one), SOURCE_FILE))) throw new IncompleteContents(`Arbre ${id} : un fichier d’origine est absent.`)
    }
    const names = db.selectDistinct({ name: mediaFiles.storedName, size: mediaFiles.size }).from(mediaFiles)
      .where(eq(mediaFiles.treeId, id)).all().flatMap(({ name, size }) => (name === null ? [] : [{ name, size }]))
    let fileBytes = 0
    for (const { name, size } of names) {
      const isPhoto = isPhotoName(name)
      const folder = isPhoto ? paths.photos(id) : current && join(paths.import(id, current), MEDIA_FOLDER)
      const found = folder && statSync(join(folder, name), { throwIfNoEntry: false })
      if (!found || (!isPhoto && found.size !== size)) throw new IncompleteContents(`Arbre ${id} : une image est absente ou incomplète.`)
      fileBytes += found.size
    }
    // Un portrait se refait depuis sa photo : son absence ne doit pas empêcher toute sauvegarde.
    const portraits = db.select({ name: individuals.portrait }).from(individuals).where(and(eq(individuals.treeId, id), isNotNull(individuals.portrait))).all()
      .flatMap(({ name }) => statSync(join(paths.photos(id), name!), { throwIfNoEntry: false }) ?? [])
    for (const { size } of portraits) fileBytes += size
    return {
      id,
      individuals: kinds.get('INDI') ?? 0,
      families: kinds.get('FAM') ?? 0,
      sources: kinds.get('SOUR') ?? 0,
      media: kinds.get('OBJE') ?? 0,
      files: names.length + portraits.length,
      fileBytes,
    }
  })
}
