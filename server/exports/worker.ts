// Fil séparé : préparer un gros arbre et ses images ne bloque pas le serveur.
import { parentPort, workerData } from 'node:worker_threads'
import { GedcomError } from '../../core/gedcom/model.ts'
import type { ExportResult } from '../../core/tree/trees.ts'
import { connect } from '../db/database.ts'
import { runExport, type ExportRequest } from './run-export.ts'

export type ExportMessage = { result: ExportResult } | { error: string }

/** Le détail d'une erreur inattendue peut citer des données : seul son type est journalisé. */
function explain(error: unknown): string {
  if (error instanceof GedcomError) return error.message
  const { code, name } = error as NodeJS.ErrnoException
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'Il n’y a plus assez de place sur le serveur pour préparer ce fichier.'
  if (code === 'ENOENT') return 'L’arbre a changé pendant la préparation. Réessaie.'
  console.error(`Export interrompu par une erreur inattendue : ${name ?? 'erreur'} ${code ?? ''}`)
  return 'Une erreur inattendue a interrompu l’export.'
}

const request = workerData as ExportRequest
const send = (message: ExportMessage) => parentPort?.postMessage(message)
const db = connect(request.dataDir, { busyTimeout: 60_000 })
try {
  send({ result: runExport(db, request) })
} catch (error) {
  send({ error: explain(error) })
} finally {
  db.$client.close()
}
