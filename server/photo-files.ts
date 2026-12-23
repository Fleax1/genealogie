import { randomInt } from 'node:crypto'
import { mkdir, open, readdir, rename, rm, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { dataPaths } from './files.ts'

/** Le navigateur réduit chaque photo avant l'envoi, à moins d'un mégaoctet en général. */
export const MAX_PHOTO_SIZE = 8 * 1024 ** 2
/** Photos d'un arbre, celles qu'on peut encore rétablir comprises. */
export const MAX_ALBUM_SIZE = 500 * 1024 ** 2
/** Place laissée libre sur le disque, que d'autres sites partagent. */
const MIN_FREE_SPACE = 2 * 1024 ** 3

/** Fichier refusé. Le message s'adresse à l'utilisateur. */
export class PhotoError extends Error {}

const newName = () => `${Array.from({ length: 24 }, () => randomInt(10)).join('')}.jpg`
const isJpeg = (content: Uint8Array) => content.length > 4 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff

async function folderSize(folder: string): Promise<number> {
  const names = await readdir(folder).catch(() => [])
  const sizes = await Promise.all(names.map((name) => stat(join(folder, name)).then(({ size }) => size, () => 0)))
  return sizes.reduce((total, size) => total + size, 0)
}

/** Refuse un fichier qui n'est pas une photo, ou trop lourd. */
export function checkPhoto(content: Uint8Array): void {
  if (!isJpeg(content)) throw new PhotoError('Ce fichier n’est pas une photo que l’application sait lire.')
  if (content.length > MAX_PHOTO_SIZE) throw new PhotoError('Cette photo est trop lourde.')
}

/** Fichiers présents dans le dossier des photos d'un arbre. */
export const listPhotos = async (dataDir: string, treeId: number): Promise<Set<string>> =>
  new Set(await readdir(dataPaths(dataDir).photos(treeId)).catch(() => []))

/** Range une image JPEG avec les photos de l'arbre. Renvoie son nom. */
export async function storePhoto(dataDir: string, treeId: number, content: Uint8Array): Promise<string> {
  checkPhoto(content)
  const folder = dataPaths(dataDir).photos(treeId)
  await mkdir(folder, { recursive: true })
  if ((await folderSize(folder)) + content.length > MAX_ALBUM_SIZE) throw new PhotoError('Cet arbre a atteint sa limite de 500 Mo de photos.')
  const { bavail, bsize } = await statfs(folder)
  if (bavail * bsize < MIN_FREE_SPACE) throw new PhotoError('Il n’y a plus assez de place sur le serveur pour une nouvelle photo.')

  const name = newName()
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

export const discardPhoto = (dataDir: string, treeId: number, name: string) => rm(join(dataPaths(dataDir).photos(treeId), name), { force: true })
