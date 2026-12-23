// Processus à part : Typst est du code natif. S'il manque de mémoire ou s'arrête net, l'application continue.
import { PrintError } from '../../core/print.ts'
import { connect } from '../db/database.ts'
import { runPrint, type PrintJob, type PrintResult } from './run-print.ts'
import { runRoadmap, type RoadmapJob } from './run-roadmap.ts'

/** `error` s'adresse à l'utilisateur. `cause`, sans donnée de l'arbre, au journal. */
export type PrintMessage = { result: PrintResult } | { error: string } | { cause: string }

process.once('message', (job: PrintJob | RoadmapJob) => {
  const db = connect(job.dataDir, { busyTimeout: 60_000 })
  let message: PrintMessage
  try {
    message = { result: 'treeId' in job ? runPrint(db, job) : runRoadmap(db, job) }
  } catch (error) {
    const { name, code } = error as NodeJS.ErrnoException
    // Le message d'une erreur inattendue peut citer l'arbre : seul son type sort.
    message = error instanceof PrintError ? { error: error.message } : { cause: [name, code].filter(Boolean).join(' ') }
  } finally {
    db.$client.close()
  }
  process.send?.(message, () => process.disconnect?.())
})
