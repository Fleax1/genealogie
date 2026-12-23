import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { PHOTO_FOLDER } from '../core/edit/photos.ts'

/** Imports d'un arbre dont le fichier d'origine est gardé. Les images ne le sont que pour le dernier, et le précédent tant qu'on peut y revenir. */
export const KEPT_SOURCE_FILES = 3

/** Emplacements dans le dossier de données. */
export const dataPaths = (dataDir: string) => ({
  database: join(dataDir, 'genealogie.sqlite'),
  backups: join(dataDir, 'backups'),
  /** Fichiers reçus, avant leur enregistrement. Vidé à chaque démarrage. */
  staging: join(dataDir, 'staging'),
  trees: join(dataDir, 'trees'),
  tree: (treeId: number) => join(dataDir, 'trees', String(treeId)),
  import: (treeId: number, folder: string) => join(dataDir, 'trees', String(treeId), folder),
  /** Photos et portraits ajoutés dans l'application. Un import n'y touche pas. */
  photos: (treeId: number) => join(dataDir, 'trees', String(treeId), PHOTO_FOLDER),
})

/**
 * Types affichés dans le navigateur. Tout autre fichier est seulement téléchargé :
 * un SVG ou une page HTML pourrait exécuter du code avec les droits de l'appli.
 */
const DISPLAYED_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.bmp': 'image/bmp', '.avif': 'image/avif', '.pdf': 'application/pdf',
}
export const displayedType = (fileName: string): string | undefined => DISPLAYED_TYPES[extname(fileName).toLowerCase()]

/** Contenu d'un dossier d'import. */
export const SOURCE_FILE = 'source'
export const MEDIA_FOLDER = 'media'

const list = (folder: string) => readdir(folder).catch(() => [])

/** Une photo est écrite juste avant d'entrer dans la base : un fichier récent et inconnu n'est pas encore un reste. */
const PHOTO_GRACE = 3600 * 1000

/** Ce qu'un arbre garde sur le disque. */
export interface TreeFiles {
  /** Dossiers d'import, du plus récent au plus ancien. */
  folders: readonly string[]
  /** Photos que la base cite, historique annulable compris. */
  photos: ReadonlySet<string>
  /** Vrai si l'on peut revenir à l'état d'avant le dernier import : ses images restent. */
  canRestore: boolean
}

/**
 * Met le dossier d'un arbre en accord avec la base : un dossier d'import
 * inconnu vient d'un import interrompu, une photo inconnue a été retirée avant le dernier import.
 */
export async function tidyTreeFiles(dataDir: string, treeId: number, { folders, photos, canRestore }: TreeFiles, now = Date.now()): Promise<void> {
  const root = dataPaths(dataDir).tree(treeId)
  for (const folder of await list(root)) {
    if (folder === PHOTO_FOLDER) {
      for (const name of await list(join(root, folder))) {
        const path = join(root, folder, name)
        if (!photos.has(name) && now - ((await stat(path).catch(() => undefined))?.mtimeMs ?? now) > PHOTO_GRACE) await rm(path, { force: true })
      }
      continue
    }
    const rank = folders.indexOf(folder)
    if (rank < 0 || rank >= KEPT_SOURCE_FILES) await rm(join(root, folder), { recursive: true, force: true })
    else if (rank > (canRestore ? 1 : 0)) await rm(join(root, folder, MEDIA_FOLDER), { recursive: true, force: true })
  }
  if (folders.length === 0) await rm(root, { recursive: true, force: true })
}

/** Au démarrage : retire ce qu'un arrêt brutal a pu laisser. */
export async function tidyAllFiles(dataDir: string, filesOf: (treeId: number) => TreeFiles): Promise<void> {
  const paths = dataPaths(dataDir)
  await rm(paths.staging, { recursive: true, force: true })
  await mkdir(paths.staging, { recursive: true })
  for (const name of await list(paths.trees)) {
    if (/^\d+$/.test(name)) await tidyTreeFiles(dataDir, Number(name), filesOf(Number(name)))
  }
}
