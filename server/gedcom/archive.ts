import { createWriteStream } from 'node:fs'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32 } from 'node:zlib'
import yauzl, { type Entry, type ZipFile } from 'yauzl'
import { GedcomError } from '../../core/gedcom/model.ts'

const MEGABYTE = 1024 * 1024

export interface ArchiveLimits {
  /** Nombre de fichiers et de dossiers. */
  entries: number
  /** Taille décompressée de tous les fichiers réunis, en octets. */
  totalSize: number
  /** Taille décompressée de gedcom.ged, en octets. */
  gedcomSize: number
}

export const ARCHIVE_LIMITS: ArchiveLimits = {
  entries: 20_000,
  totalSize: 4096 * MEGABYTE,
  gedcomSize: 256 * MEGABYTE,
}

export interface GedcomArchive {
  gedcom: Uint8Array
  /** Noms des autres fichiers, dossiers exclus. */
  files: string[]
}

const GEDCOM_ENTRY = 'gedcom.ged'
const SYMBOLIC_LINK = 0o120000
const FILE_TYPE_MASK = 0o170000

const refuse = (reason: string) => new GedcomError(`Archive refusée : ${reason}`)

/** Panne du disque pendant l'écriture : l'archive n'y est pour rien. */
const isDiskError = (error: unknown) => /^(ENOSPC|EDQUOT|EACCES|EPERM|EIO|EROFS|EEXIST|ENOENT)$/.test((error as NodeJS.ErrnoException)?.code ?? '')

/** yauzl refuse de lui-même les chemins sortants et les tailles mensongères. Ses messages citent des noms de fichiers. */
function translate(error: unknown): unknown {
  if (error instanceof GedcomError || isDiskError(error)) return error
  const message = error instanceof Error ? error.message : ''
  if (/relative path|absolute path|invalid characters in fileName/.test(message)) {
    return refuse('un fichier veut s’écrire en dehors de son dossier.')
  }
  if (/too many bytes|not enough bytes|size mismatch/.test(message)) {
    return refuse('la taille annoncée d’un fichier est fausse.')
  }
  return refuse('le fichier ZIP est abîmé ou incomplet.')
}

function checkEntry(entry: Entry): void {
  if (entry.isEncrypted()) throw refuse('elle est protégée par un mot de passe.')
  const unixMode = entry.externalFileAttributes >>> 16
  if ((unixMode & FILE_TYPE_MASK) === SYMBOLIC_LINK) throw refuse('elle contient un lien symbolique.')
}

async function listEntries(zip: ZipFile, limits: ArchiveLimits): Promise<Map<string, Entry>> {
  if (zip.entryCount > limits.entries) throw refuse(`elle contient plus de ${limits.entries} fichiers.`)
  return new Promise((resolve, reject) => {
    const entries = new Map<string, Entry>()
    let totalSize = 0
    zip.on('error', reject)
    zip.on('end', () => resolve(entries))
    zip.on('entry', (entry: Entry) => {
      try {
        checkEntry(entry)
        totalSize += entry.uncompressedSize
        if (totalSize > limits.totalSize) throw refuse('son contenu décompressé est trop volumineux.')
        if (entries.has(entry.fileName)) throw refuse('deux fichiers portent le même nom.')
        entries.set(entry.fileName, entry)
        zip.readEntry()
      } catch (error) {
        reject(error)
      }
    })
    zip.readEntry()
  })
}

async function readEntry(zip: ZipFile, entry: Entry, maxSize: number): Promise<Uint8Array> {
  if (entry.uncompressedSize > maxSize) throw refuse('le fichier gedcom.ged est trop volumineux.')
  const stream = await zip.openReadStreamPromise(entry)
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  const content = Buffer.concat(chunks)
  if (crc32(content) !== entry.crc32) throw refuse('le fichier gedcom.ged est abîmé.')
  return content
}

const openArchive = (path: string) =>
  yauzl.openPromise(path, { lazyEntries: true, autoClose: false, strictFileNames: true })

/** Lit un .gdz en mémoire après avoir contrôlé toutes ses entrées. N'écrit rien sur le disque. */
export async function readArchive(path: string, limits = ARCHIVE_LIMITS): Promise<GedcomArchive> {
  let zip: ZipFile | undefined
  try {
    zip = await openArchive(path)
    const entries = await listEntries(zip, limits)
    const gedcom = entries.get(GEDCOM_ENTRY)
    if (!gedcom) throw refuse('elle ne contient pas de fichier gedcom.ged à sa racine.')
    return {
      gedcom: await readEntry(zip, gedcom, limits.gedcomSize),
      files: [...entries.keys()].filter((name) => name !== GEDCOM_ENTRY && !name.endsWith('/')),
    }
  } catch (error) {
    throw translate(error)
  } finally {
    zip?.close()
  }
}

/**
 * Extrait des fichiers d'une archive. `targets` associe un nom d'entrée, accents
 * composés, au chemin où l'écrire : aucun nom de l'archive ne sert de chemin.
 * Contrôle la taille réelle et la somme de contrôle. Renvoie la taille de chaque fichier trouvé.
 */
export async function extractFiles(
  path: string,
  targets: ReadonlyMap<string, string>,
  onFile: (done: number) => void = () => {},
  limits = ARCHIVE_LIMITS,
): Promise<Map<string, number>> {
  let zip: ZipFile | undefined
  try {
    zip = await openArchive(path)
    const sizes = new Map<string, number>()
    for (const [entryName, entry] of await listEntries(zip, limits)) {
      const name = entryName.normalize('NFC')
      const target = targets.get(name)
      if (target === undefined || sizes.has(name)) continue
      let checksum = 0
      let size = 0
      const control = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          checksum = crc32(chunk, checksum)
          size += chunk.length
          done(null, chunk)
        },
      })
      await pipeline(await zip.openReadStreamPromise(entry), control, createWriteStream(target, { flags: 'wx' }))
      if (checksum !== entry.crc32 || size !== entry.uncompressedSize) throw refuse('un des fichiers joints est abîmé.')
      sizes.set(name, size)
      onFile(sizes.size)
    }
    return sizes
  } catch (error) {
    throw translate(error)
  } finally {
    zip?.close()
  }
}
