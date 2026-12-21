import { open, readFile, stat } from 'node:fs/promises'
import { GedcomError, type GedcomDataset } from '../../core/gedcom/model.ts'
import { parseGedcom } from '../../core/gedcom/parse.ts'
import { ARCHIVE_LIMITS, readArchive } from './archive.ts'

export interface GedcomFile {
  format: 'GED' | 'GDZ'
  dataset: GedcomDataset
  /** Fichiers joints, pour un GDZ seulement. */
  archiveFiles?: string[]
}

async function isZip(path: string): Promise<boolean> {
  const file = await open(path)
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(4), 0, 4, 0)
    // « PK » puis une entrée, ou la fin d'une archive vide.
    return bytesRead === 4 && ['504b0304', '504b0506'].includes(buffer.toString('hex'))
  } finally {
    await file.close()
  }
}

/** Lit un .ged ou un .gdz. Le type vient du contenu, pas de l'extension. */
export async function readGedcomFile(path: string): Promise<GedcomFile> {
  if (await isZip(path)) {
    const { gedcom, files } = await readArchive(path)
    return { format: 'GDZ', dataset: parseGedcom(gedcom), archiveFiles: files }
  }
  if ((await stat(path)).size > ARCHIVE_LIMITS.gedcomSize) {
    throw new GedcomError('Ce fichier est trop volumineux pour être un GEDCOM.')
  }
  return { format: 'GED', dataset: parseGedcom(await readFile(path)) }
}
