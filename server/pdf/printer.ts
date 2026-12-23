import { fork } from 'node:child_process'
import { join } from 'node:path'
import { PrintError, type PrintRequest } from '../../core/print/print.ts'
import { viewOf, type TreeScope } from '../trees/access.ts'
import type { PrintMessage } from './process.ts'
import type { PrintJob, PrintResult } from './run-print.ts'

const PROGRAM = join(import.meta.dirname, 'process.ts')
const TIME_LIMIT = 120_000
/** Demandes qui attendent leur tour, toutes personnes confondues. */
const MAX_WAITING = 10

/** Trop de demandes à la fois. */
export class PrinterBusy extends Error {}

/** Prépare les documents l'un après l'autre, pour ménager la mémoire. Un document abandonné laisse aussitôt sa place. */
export class Printer {
  readonly #dataDir: string
  #queue: Promise<unknown> = Promise.resolve()
  #waiting = 0

  constructor(dataDir: string) {
    this.#dataDir = dataDir
  }

  print(scope: TreeScope, request: PrintRequest, signal?: AbortSignal): Promise<PrintResult> {
    if (this.#waiting >= MAX_WAITING) throw new PrinterBusy('Plusieurs documents sont déjà en préparation. Réessaie dans un instant.')
    this.#waiting++
    const { treeId, userId } = scope
    const result = this.#queue
      .then(() => this.#run({ dataDir: this.#dataDir, treeId, userId, view: viewOf(scope), request }, signal))
      .finally(() => this.#waiting--)
    this.#queue = result.catch(() => {})
    return result
  }

  #run(job: PrintJob, signal?: AbortSignal): Promise<PrintResult> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new PrintError('Cette demande a été abandonnée.'))
      const child = fork(PROGRAM, [], { serialization: 'advanced', execArgv: ['--max-old-space-size=384'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
      const stop = () => child.kill('SIGKILL')
      const timer = setTimeout(stop, TIME_LIMIT)
      signal?.addEventListener('abort', stop, { once: true })
      let answer: PrintMessage | undefined
      let cause = ''
      child.on('message', (one: PrintMessage) => (answer = one))
      child.on('error', ({ name }) => (cause = name))
      child.on('close', (code, killedBy) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        if (answer && 'result' in answer) return resolve(answer.result)
        if (answer && 'error' in answer) return reject(new PrintError(answer.error))
        if (!signal?.aborted) console.error(`Impression interrompue : ${answer?.cause ?? (cause || String(killedBy ?? code))}`)
        reject(new PrintError('Ce document n’a pas pu être préparé. Essaie avec moins de générations ou sans les photos.'))
      })
      child.send(job)
    })
  }
}
