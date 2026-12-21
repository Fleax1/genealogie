import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Vérifie que le dossier de données existe et accepte l'écriture. */
export async function isStorageWritable(dataDir: string): Promise<boolean> {
  const probe = join(dataDir, `.health-${randomUUID()}`)
  try {
    await mkdir(dataDir, { recursive: true })
    await writeFile(probe, '')
    await rm(probe)
    return true
  } catch {
    return false
  }
}
