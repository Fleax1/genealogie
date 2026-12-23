import { randomInt } from 'node:crypto'
import { copyFile, mkdir, open, readdir, rename, rm, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import type { FileType } from '../core/edit/photos.ts'
import { whenFree } from './db/database.ts'
import { dataPaths } from './files.ts'

/** Le navigateur réduit chaque photo avant l'envoi, à moins d'un mégaoctet en général. */
export const MAX_PHOTO_SIZE = 8 * 1024 ** 2
/** Un acte joint par Claude garde sa taille : le serveur ne sait pas réduire une image. */
export const MAX_ACT_SIZE = 20 * 1024 ** 2
export const ACT_SIZE_LIMIT = `${MAX_ACT_SIZE / 1024 ** 2} Mo au plus`
export const ACT_TOO_HEAVY = `Ce fichier est trop lourd : ${ACT_SIZE_LIMIT}.`
/** Photos d'un arbre, celles qu'on peut encore rétablir comprises. */
export const MAX_ALBUM_SIZE = 500 * 1024 ** 2
/** Place laissée libre sur le disque, que d'autres sites partagent. */
const MIN_FREE_SPACE = 2 * 1024 ** 3

/** Fichier refusé. Le message s'adresse à l'utilisateur. */
export class PhotoError extends Error {}

const newName = (type: FileType) => `${Array.from({ length: 24 }, () => randomInt(10)).join('')}.${type}`
const startsWith = (content: Uint8Array, text: string, at = 0) => Buffer.from(content.subarray(at, at + text.length)).toString('latin1') === text

/** Format d'un fichier d'après ses premiers octets : ni son nom, ni ce que dit un site ne comptent. */
export function sniffType(content: Uint8Array): FileType | undefined {
  if (content.length <= 4) return undefined
  if (startsWith(content, '\xff\xd8\xff')) return 'jpg'
  if (startsWith(content, '\x89PNG\r\n\x1a\n')) return 'png'
  if (startsWith(content, 'RIFF') && startsWith(content, 'WEBP', 8)) return 'webp'
  return startsWith(content, '%PDF-') ? 'pdf' : undefined
}

async function folderSize(folder: string): Promise<number> {
  const names = await readdir(folder).catch(() => [])
  const sizes = await Promise.all(names.map((name) => stat(join(folder, name)).then(({ size }) => size, () => 0)))
  return sizes.reduce((total, size) => total + size, 0)
}

/** Refuse un fichier qui n'est pas une photo, ou trop lourd. */
export function checkPhoto(content: Uint8Array): void {
  if (sniffType(content) !== 'jpg') throw new PhotoError('Ce fichier n’est pas une photo que l’application sait lire.')
  if (content.length > MAX_PHOTO_SIZE) throw new PhotoError('Cette photo est trop lourde.')
}

/** Refuse un acte que l'application ne sait pas montrer, ou trop lourd. */
export function checkActFile(content: Uint8Array): void {
  if (sniffType(content) === undefined) throw new PhotoError('Ce fichier n’est ni une image JPEG, PNG ou WebP, ni un PDF.')
  if (content.length > MAX_ACT_SIZE) throw new PhotoError(ACT_TOO_HEAVY)
}

/** Fichiers présents dans le dossier des photos d'un arbre. */
export const listPhotos = async (dataDir: string, treeId: number): Promise<Set<string>> =>
  new Set(await readdir(dataPaths(dataDir).photos(treeId)).catch(() => []))

async function checkRoom(folder: string, size: number): Promise<void> {
  if ((await folderSize(folder)) + size > MAX_ALBUM_SIZE) throw new PhotoError('Cet arbre a atteint sa limite de 500 Mo de photos.')
  const { bavail, bsize } = await statfs(folder)
  if (bavail * bsize < size + MIN_FREE_SPACE) throw new PhotoError('Il n’y a plus assez de place sur le serveur pour une nouvelle photo.')
}

/** Range un fichier avec les photos de l'arbre. Renvoie son nom. `check` : une photo réduite par le navigateur, ou un acte. */
export async function storePhoto(dataDir: string, treeId: number, content: Uint8Array, check = checkPhoto): Promise<string> {
  check(content)
  const folder = dataPaths(dataDir).photos(treeId)
  await mkdir(folder, { recursive: true })
  await checkRoom(folder, content.length)

  const name = newName(sniffType(content)!)
  const path = join(folder, name)
  // Un nom provisoire, puis le nom définitif : la base ne cite jamais une photo coupée.
  const file = await open(`${path}.partiel`, 'wx')
  try {
    await file.writeFile(content)
    await file.sync()
  } finally {
    await file.close()
  }
  await rename(`${path}.partiel`, path)
  return name
}

/** Un fichier à copier, et son nom parmi les photos de l'autre arbre. */
export interface FileCopy {
  path: string
  name: string
  size: number
}
/** Taille d'un fichier et nom de sa copie. « missing » s'il n'est plus là, « unsupported » si ce n'est pas une image que l'appli range. */
export async function prepareFileCopy(path: string): Promise<FileCopy | 'missing' | 'unsupported'> {
  const file = await open(path).catch(() => undefined)
  if (!file) return 'missing'
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(16), 0, 16, 0)
    const type = sniffType(buffer.subarray(0, bytesRead))
    return type ? { path, name: newName(type), size: (await file.stat()).size } : 'unsupported'
  } finally {
    await file.close()
  }
}
/** Copie des fichiers avec les photos d'un arbre, puis écrit dans la base ce qui les cite. Ils ne restent pas si l'écriture n'a pas lieu. */
export async function keepCopies<T>({ dataDir, treeId }: { dataDir: string; treeId: number }, files: readonly FileCopy[], write: () => T, isDone: (outcome: T) => boolean): Promise<T> {
  const folder = dataPaths(dataDir).photos(treeId)
  let isKept = false
  try {
    if (files.length > 0) {
      await mkdir(folder, { recursive: true })
      await checkRoom(folder, files.reduce((sum, { size }) => sum + size, 0))
    }
    for (const { path, name } of files) {
      const partial = join(folder, `${name}.partiel`)
      await copyFile(path, partial)
      const file = await open(partial, 'r+')
      await file.sync().finally(() => file.close())
      await rename(partial, join(folder, name))
    }
    const outcome = await whenFree(write)
    isKept = isDone(outcome)
    return outcome
  } finally {
    if (!isKept) for (const { name } of files) for (const one of [name, `${name}.partiel`]) await discardPhoto(dataDir, treeId, one)
  }
}

export const discardPhoto = (dataDir: string, treeId: number, name: string) => rm(join(dataPaths(dataDir).photos(treeId), name), { force: true })

/** Range des fichiers, puis écrit dans la base ce qui les cite. Ils ne restent pas sur le disque si l'écriture n'a pas lieu. */
export async function keepPhotos<T>(
  { dataDir, treeId, check }: { dataDir: string; treeId: number; check?: typeof checkPhoto }, contents: readonly Uint8Array[],
  write: (names: string[]) => T, isDone: (outcome: T) => boolean,
): Promise<T> {
  const names: string[] = []
  let isKept = false
  try {
    for (const content of contents) names.push(await storePhoto(dataDir, treeId, content, check))
    const outcome = await whenFree(() => write(names))
    isKept = isDone(outcome)
    return outcome
  } finally {
    if (!isKept) for (const name of names) await discardPhoto(dataDir, treeId, name)
  }
}
