import { createHash } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { FoundPortrait } from '../../core/gedcom/app-lines.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { archivePath } from '../../core/gedcom/report.ts'
import { PHOTO_FOLDER } from '../../core/edit/photos.ts'
import { dataPaths } from '../files.ts'
import { extractFiles } from '../gedcom/archive.ts'
import { checkPhoto, PhotoError, storePhoto } from '../photo-files.ts'

/**
 * Photos et portraits d'un fichier exporté par l'application. Ceux que l'arbre a déjà se reconnaissent à leur contenu et
 * gardent leur fichier : ils ne sont ni doublés, ni donnés pour des changements.
 */

const EXPORTED_PHOTO = /^images\/photo-(\d+)(?:-\d+)?\.(?:jpg|png|webp|pdf)$/
const hashOf = (content: Uint8Array) => createHash('sha256').update(content).digest('hex')

interface Images {
  source: string
  /** Dossier provisoire de l'import. */
  staged: string
  dataDir: string
  treeId: number
  /** Fichiers de l'archive. undefined pour un GEDCOM seul. */
  archiveFiles: readonly string[] | undefined
}

/** Écrit dans les fiches lues le nom des fichiers que l'arbre a déjà. Renvoie les portraits qu'il n'a pas. */
export async function adoptImages(
  { source, staged, dataDir, treeId, archiveFiles }: Images,
  dataset: { records: readonly GedcomStructure[] },
  portraits: readonly FoundPortrait[],
  current: { photoNames: ReadonlyMap<number, string>; portraits: ReadonlySet<string> },
): Promise<FoundPortrait[]> {
  const inArchive = new Set(archiveFiles?.map((name) => name.normalize('NFC')))
  const photos = dataset.records.flatMap((record) => (record.tag === 'OBJE' ? record.children : [])).flatMap((line) => {
    const path = line.tag === 'FILE' ? archivePath(line.payload ?? '') : ''
    const name = current.photoNames.get(Number(EXPORTED_PHOTO.exec(path)?.[1]))
    return name === undefined ? [] : [{ line, entry: path, name }]
  })
  if (photos.length === 0 && portraits.length === 0) return []

  const waiting = join(staged, 'photos')
  await rm(waiting, { recursive: true, force: true })
  await mkdir(waiting)
  try {
    const entries = [...photos, ...portraits].map(({ entry }) => entry).filter((entry) => inArchive.has(entry))
    const targets = new Map([...new Set(entries)].map((entry, rank) => [entry, join(waiting, String(rank))]))
    const found = targets.size > 0 ? await extractFiles(source, targets) : new Map<string, number>()
    const read = (entry: string) => (found.has(entry) ? readFile(targets.get(entry)!) : undefined)
    const own = async (name: string) => hashOf(await readFile(join(dataPaths(dataDir).photos(treeId), name)).catch(() => Buffer.alloc(0)))

    for (const { line, entry, name } of photos) {
      const content = await read(entry)
      // Sans image jointe, le nom suffit : il porte le numéro de la photo.
      if (content ? hashOf(content) === (await own(name)) : archiveFiles === undefined) line.payload = `${PHOTO_FOLDER}/${name}`
    }
    if (portraits.length === 0) return []
    const known = new Map<string, string>()
    for (const name of current.portraits) known.set(await own(name), name)
    const unknown: FoundPortrait[] = []
    for (const portrait of portraits) {
      const { person, line, entry } = portrait
      try {
        const content = await read(entry)
        if (!content) throw new PhotoError('Fichier absent.')
        checkPhoto(content)
        const name = known.get(hashOf(content))
        if (name === undefined) unknown.push(portrait)
        else line.payload = `${PHOTO_FOLDER}/${name}`
      } catch (error) {
        if (!(error instanceof PhotoError)) throw error
        // Image refusée : la personne garde ses initiales, et la photo d'origine reste sur sa fiche.
        person.children = person.children.filter((child) => child !== line)
      }
    }
    return unknown
  } finally {
    await rm(waiting, { recursive: true, force: true })
  }
}

/** Range les nouveaux portraits avec les photos de l'arbre, une fois l'import confirmé. */
export async function storePortraits({ source, staged, dataDir, treeId }: Images, portraits: readonly FoundPortrait[]): Promise<void> {
  if (portraits.length === 0) return
  const waiting = join(staged, 'photos')
  await mkdir(waiting)
  const targets = new Map(portraits.map(({ entry }, rank) => [entry, join(waiting, String(rank))]))
  await extractFiles(source, targets)
  for (const { person, line, entry } of portraits) {
    try {
      line.payload = `${PHOTO_FOLDER}/${await storePhoto(dataDir, treeId, await readFile(targets.get(entry)!))}`
    } catch (error) {
      if (!(error instanceof PhotoError)) throw error
      person.children = person.children.filter((child) => child !== line)
    }
  }
  await rm(waiting, { recursive: true, force: true })
}
