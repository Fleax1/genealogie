// Affiche les compteurs d'un ou plusieurs GEDCOM, sans aucune donnée personnelle.
// npm run gedcom               : tous les fichiers de data/private/
// npm run gedcom -- arbre.gdz  : les fichiers indiqués
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { GedcomError } from '../core/gedcom/model.ts'
import { reportOn } from '../core/gedcom/report.ts'
import { formatReport } from '../server/gedcom/format-report.ts'
import { readGedcomFile } from '../server/gedcom/read-file.ts'

const DEFAULT_FOLDER = join(import.meta.dirname, '../data/private')

async function defaultFiles(): Promise<string[]> {
  const names = await readdir(DEFAULT_FOLDER).catch(() => [])
  return names
    .filter((name) => /\.(ged|gdz)$/i.test(name) && !name.startsWith('.'))
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((name) => join(DEFAULT_FOLDER, name))
}

function explain(error: unknown): string {
  if (error instanceof GedcomError) return error.message
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOENT') return 'Fichier introuvable.'
  if (code === 'EISDIR') return 'C’est un dossier, pas un fichier.'
  if (code === 'EACCES' || code === 'EPERM') return 'Lecture interdite par le système.'
  // Le message d'origine pourrait citer le contenu du fichier.
  return 'Erreur inattendue pendant la lecture.'
}

const files = process.argv.length > 2 ? process.argv.slice(2) : await defaultFiles()
if (files.length === 0) {
  console.error('Aucun fichier .ged ou .gdz dans data/private/. Dépose tes fichiers dans ce dossier, puis relance.')
  process.exitCode = 1
} else if (process.argv.length === 2) {
  // Un nom de fichier contient souvent un nom de famille : seul son rang est affiché.
  console.log('Fichiers de data/private/, dans l’ordre alphabétique.')
}

for (const [index, path] of files.entries()) {
  try {
    const { size } = await stat(path)
    console.log(`\nFichier ${index + 1} (${(size / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo)`)
    const { format, dataset, archiveFiles } = await readGedcomFile(path)
    const report = reportOn(dataset, archiveFiles)
    console.log(formatReport(report, format))
    const { total, interpreted, kept, unreadable } = report.lines
    if (total !== interpreted + kept + unreadable) {
      throw new GedcomError('Des lignes manquent au rapport. C’est un défaut de l’appli : signale-le.')
    }
  } catch (error) {
    console.error(`  Refusé. ${explain(error)}`)
    process.exitCode = 1
  }
}
