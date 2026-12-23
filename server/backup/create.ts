import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { copyFile, link, mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { createGzip } from 'node:zlib'
import { Encrypter } from 'age-encryption'
import type { BackupConfig } from '../config.ts'
import { connect } from '../db/database.ts'
import { dataPaths, MEDIA_FOLDER } from '../files.ts'
import { forgetSessions } from '../trees/writer/accounts.ts'
import { forgetSnapshots } from '../trees/writer/trees.ts'
import { countContents, IncompleteContents, listImportFolders, MANIFEST, type Manifest } from './contents.ts'
import { archiveName, KEPT_ARCHIVES, sortArchives } from './schedule.ts'

const ATTEMPTS = 5
const PARTIAL = '.partiel'

/** Deuxième nom pour le même fichier, sans le recopier. Certains disques ne le permettent pas. */
const duplicate = (from: string, to: string) => link(from, to).catch((error: NodeJS.ErrnoException) => {
  if (error.code === 'ENOENT') throw error
  return copyFile(from, to)
})

async function duplicateFolder(from: string, to: string, except?: string): Promise<void> {
  await mkdir(to, { recursive: true })
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name === except) continue
    const [source, target] = [join(from, entry.name), join(to, entry.name)]
    await (entry.isDirectory() ? duplicateFolder(source, target) : duplicate(source, target))
  }
}

/** Rassemble dans `folder` une copie de la base et des fichiers qu'elle annonce. */
async function gather(dataDir: string, folder: string, now: number): Promise<Manifest> {
  await mkdir(folder, { recursive: true })
  const live = connect(dataDir, { busyTimeout: 60_000 })
  try {
    live.$client.prepare('VACUUM INTO ?').run(dataPaths(folder).database)
  } finally {
    live.$client.close()
  }
  const copy = connect(folder)
  try {
    // Une sauvegarde volée ou restaurée ne doit pas rouvrir une session.
    forgetSessions(copy)
    forgetSnapshots(copy)
    for (const { treeId, folders } of listImportFolders(copy)) {
      for (const [rank, name] of folders.entries()) await duplicateFolder(dataPaths(dataDir).import(treeId, name), dataPaths(folder).import(treeId, name), rank > 0 ? MEDIA_FOLDER : undefined)
      if (existsSync(dataPaths(dataDir).photos(treeId))) await duplicateFolder(dataPaths(dataDir).photos(treeId), dataPaths(folder).photos(treeId))
    }
    const manifest: Manifest = { version: 1, createdAt: now, trees: countContents(copy, folder) }
    await writeFile(join(folder, MANIFEST), JSON.stringify(manifest, null, 2))
    return manifest
  } finally {
    copy.$client.close()
  }
}

/** Un import qui se termine au même moment change les fichiers : tout est alors repris. */
async function gatherStable(dataDir: string, folder: string, now: number): Promise<Manifest> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await gather(dataDir, folder, now)
    } catch (error) {
      const isUnstable = error instanceof IncompleteContents || (error as NodeJS.ErrnoException).code === 'ENOENT'
      if (!isUnstable || attempt === ATTEMPTS) throw error
      await rm(folder, { recursive: true, force: true })
    }
  }
}

async function encryptFolder(folder: string, target: string, publicKey: string): Promise<void> {
  const tar = spawn('tar', ['-cf', '-', '.'], { cwd: folder, stdio: ['ignore', 'pipe', 'ignore'] })
  const finished = new Promise<void>((resolve, reject) => {
    tar.once('error', reject)
    tar.once('close', (code) => (code === 0 ? resolve() : reject(new Error(`tar s’est arrêté avec le code ${code}`))))
  })
  finished.catch(() => {})
  const encrypter = new Encrypter()
  encrypter.addRecipient(publicKey)
  const gzip = createGzip()
  const compressed = pipeline(tar.stdout, gzip)
  compressed.catch(() => {})
  try {
    const encrypted = await encrypter.encrypt(Readable.toWeb(gzip) as globalThis.ReadableStream<Uint8Array>)
    await pipeline(Readable.fromWeb(encrypted as ReadableStream<Uint8Array>), createWriteStream(target))
    await compressed
    await finished
  } finally {
    tar.kill()
  }
  // Écrit pour de bon sur le disque avant de prendre son nom définitif.
  const file = await open(target, 'r+')
  await file.sync()
  await file.close()
}

export interface BackupResult {
  path: string
  size: number
  manifest: Manifest
}

/** Crée une archive chiffrée complète, puis retire les plus anciennes. */
export async function createBackup(dataDir: string, { folder, publicKey }: BackupConfig, now = Date.now()): Promise<BackupResult> {
  const gathered = join(dataPaths(dataDir).staging, `sauvegarde-${randomUUID()}`)
  const path = join(folder, archiveName(now))
  try {
    await mkdir(folder, { recursive: true })
    // Restes d'un arrêt brutal : ils prendraient la place de la nouvelle archive.
    for (const name of await readdir(folder)) if (name.endsWith(PARTIAL)) await rm(join(folder, name))
    const manifest = await gatherStable(dataDir, gathered, now)
    await encryptFolder(gathered, path + PARTIAL, publicKey)
    await rename(path + PARTIAL, path)
    for (const name of sortArchives(await readdir(folder)).slice(KEPT_ARCHIVES)) await rm(join(folder, name))
    return { path, size: (await stat(path)).size, manifest }
  } finally {
    await rm(path + PARTIAL, { force: true })
    await rm(gathered, { recursive: true, force: true })
  }
}

