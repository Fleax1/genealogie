// Fil séparé : la lecture et l'enregistrement d'un gros arbre ne bloquent pas le serveur.
import { parentPort, workerData } from 'node:worker_threads'
import type { ImportStep } from '../../core/tree/trees.ts'
import { connect } from '../db/database.ts'
import { explainImportError } from './errors.ts'
import { runImport, type ImportOutcome, type ImportRequest } from './run-import.ts'

export type WorkerMessage =
  | { type: 'progress'; step: ImportStep; done?: number; total?: number }
  | { type: 'outcome'; outcome: ImportOutcome }
  | { type: 'error'; message: string }

const send = (message: WorkerMessage) => parentPort?.postMessage(message)
const request = workerData as ImportRequest
const db = connect(request.dataDir, { busyTimeout: 60_000 })
try {
  const outcome = await runImport(db, request, (step, done, total) =>
    send({ type: 'progress', step, ...(done !== undefined && { done }), ...(total !== undefined && { total }) }),
  )
  send({ type: 'outcome', outcome })
} catch (error) {
  send({ type: 'error', message: explainImportError(error) })
} finally {
  db.$client.close()
}
