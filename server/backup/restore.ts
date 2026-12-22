import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { isDeepStrictEqual } from 'node:util'
import { createGunzip } from 'node:zlib'
import { Decrypter } from 'age-encryption'
import { connect } from '../db/database.ts'
import { countContents, MANIFEST, type Manifest } from './contents.ts'

/** Refus à montrer tel quel. */
export class RestoreError extends Error {}

async function extract(archive: string, folder: string, privateKey: string): Promise<void> {
  const decrypter = new Decrypter()
  try {
    decrypter.addIdentity(privateKey)
  } catch {
    throw new RestoreError('Cette clé privée n’est pas valide. Elle commence par « AGE-SECRET-KEY- ».')
  }
  const source = createReadStream(archive)
  let decrypted: globalThis.ReadableStream<Uint8Array>
  try {
    decrypted = await decrypter.decrypt(Readable.toWeb(source) as globalThis.ReadableStream<Uint8Array>)
  } catch (error) {
    source.destroy()
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new RestoreError('Cette sauvegarde n’existe pas.')
    throw new RestoreError('Cette clé n’ouvre pas cette sauvegarde, ou le fichier est abîmé.')
  }
  const tar = spawn('tar', ['-xf', '-'], { cwd: folder, stdio: ['pipe', 'ignore', 'ignore'] })
  const finished = new Promise<number | null>((resolve, reject) => {
    tar.once('error', reject)
    tar.once('close', resolve)
  })
  finished.catch(() => {})
  // tar s'arrête à la fin de l'archive, parfois avant d'avoir tout lu. La suite est
  // lue quand même : c'est elle qui prouve que le fichier est entier. Son code de sortie fait foi.
  tar.stdin.on('error', () => {})
  const input = new Writable({
    write: (chunk: Buffer, _encoding, done) => void tar.stdin.write(chunk, () => done()),
    // Sans attendre tar.stdin : si tar s'est déjà arrêté, Node n'annonce jamais cette fin,
    // et la restauration restait bloquée. C'est « finished » qui dit quand tar a tout écrit.
    final: (done) => {
      tar.stdin.end()
      done()
    },
  })
  try {
    await pipeline(Readable.fromWeb(decrypted as ReadableStream<Uint8Array>), createGunzip(), input)
    if ((await finished) !== 0) throw new Error('tar')
  } catch {
    tar.kill()
    // Sous Windows, le dossier ne peut pas être effacé tant que tar y est encore.
    await finished.catch(() => {})
    throw new RestoreError('Cette sauvegarde est incomplète ou abîmée.')
  }
}

/**
 * Restaure une sauvegarde dans un dossier vide, puis compare son contenu à
 * l'inventaire. Rien n'apparaît dans `folder` tant que tout n'est pas vérifié.
 */
export async function restoreBackup(archive: string, folder: string, privateKey: string): Promise<Manifest> {
  await mkdir(folder, { recursive: true })
  if ((await readdir(folder)).length > 0) throw new RestoreError('Ce dossier n’est pas vide. Rien n’a été modifié.')
  // Dans le dossier lui-même : en Docker, c'est le volume, et le reste du disque n'est pas accessible.
  const partial = join(folder, '.restauration')
  await mkdir(partial)
  try {
    await extract(archive, partial, privateKey)
    const manifest = JSON.parse(await readFile(join(partial, MANIFEST), 'utf8')) as Manifest
    const db = connect(partial)
    try {
      if (db.$client.pragma('integrity_check', { simple: true }) !== 'ok') throw new RestoreError('La base restaurée est abîmée.')
      if (!isDeepStrictEqual(countContents(db, partial), manifest.trees)) {
        throw new RestoreError('Le contenu restauré ne correspond pas à l’inventaire de la sauvegarde.')
      }
    } finally {
      db.$client.close()
    }
    await rm(join(partial, MANIFEST))
    for (const name of await readdir(partial)) await rename(join(partial, name), join(folder, name))
    return manifest
  } finally {
    await rm(partial, { recursive: true, force: true })
  }
}
