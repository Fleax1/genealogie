import { GedcomError } from '../../core/gedcom/model.ts'

/** Message pour l'utilisateur. Le détail d'une erreur inattendue peut citer des données : seul son type est journalisé. */
export function explainImportError(error: unknown): string {
  if (error instanceof GedcomError) return error.message
  const { code, name } = error as NodeJS.ErrnoException
  if (code === 'ENOSPC' || code === 'EDQUOT' || code === 'SQLITE_FULL') {
    return 'Il n’y a plus assez de place sur le disque pour importer ce fichier.'
  }
  console.error(`Import interrompu par une erreur inattendue : ${name ?? 'erreur'} ${code ?? ''}`)
  return 'Une erreur inattendue a interrompu l’import.'
}
