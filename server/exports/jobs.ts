import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { BranchChoice } from '../../core/branch.ts'
import type { ExportFormat } from '../../core/gedcom/export.ts'
import type { ExportJob } from '../../core/trees.ts'
import { dataPaths } from '../files.ts'
import type { TreeScope } from '../trees/access.ts'
import { EXPORT_FILE, type ExportRequest } from './run-export.ts'
import type { ExportMessage } from './worker.ts'

/** Durée pendant laquelle un fichier préparé reste à télécharger. */
const LIFETIME = 3600 * 1000

interface Entry {
  job: ExportJob
  isCancelled: boolean
  worker?: Worker
  timer?: NodeJS.Timeout
  finished: Promise<void>
}

/** Fichiers préparés, un par arbre : le dernier remplace le précédent. Ils passent l'un après l'autre pour ménager la mémoire. */
export class ExportJobs {
  readonly #dataDir: string
  readonly #entries = new Map<number, Entry>()
  #queue: Promise<void> = Promise.resolve()

  constructor(dataDir: string) {
    this.#dataDir = dataDir
  }

  get(treeId: number): ExportJob | null {
    return this.#entries.get(treeId)?.job ?? null
  }

  /** Lance la préparation en arrière-plan. */
  async start({ treeId, userId }: TreeScope, format: ExportFormat, branch: BranchChoice): Promise<ExportJob> {
    const previous = this.#entries.get(treeId)
    const id = randomUUID()
    const entry: Entry = { job: { id, format, state: 'running' }, isCancelled: false, finished: Promise.resolve() }
    this.#entries.set(treeId, entry)
    if (previous) await this.#stop(previous)
    entry.finished = this.#queue.then(() => this.#run(treeId, entry, { dataDir: this.#dataDir, treeId, userId, format, branch, folder: id }))
    this.#queue = entry.finished
    return entry.job
  }

  /** Fichier prêt à être envoyé. */
  file(treeId: number, id: string): { path: string; fileName: string } | undefined {
    const job = this.#entries.get(treeId)?.job
    return job?.state === 'ready' && job.id === id ? { path: join(this.#folder(id), EXPORT_FILE), fileName: job.result.fileName } : undefined
  }

  /** Oublie le fichier d'un arbre, prêt ou en cours. */
  async discard(treeId: number): Promise<void> {
    const entry = this.#entries.get(treeId)
    if (!entry) return
    this.#entries.delete(treeId)
    await this.#stop(entry)
  }

  #folder(id: string): string {
    return join(dataPaths(this.#dataDir).staging, id)
  }

  async #stop(entry: Entry): Promise<void> {
    entry.isCancelled = true
    clearTimeout(entry.timer)
    if (entry.worker) {
      await entry.worker.terminate()
      await entry.finished
    }
    await rm(this.#folder(entry.job.id), { recursive: true, force: true })
  }

  async #run(treeId: number, entry: Entry, request: ExportRequest): Promise<void> {
    if (entry.isCancelled) return
    const { id, format } = entry.job
    const message = await new Promise<ExportMessage>((resolve) => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: request })
      entry.worker = worker
      let answer: ExportMessage | undefined
      worker.on('message', (one: ExportMessage) => (answer = one))
      worker.on('error', (error) => {
        console.error(`Export interrompu par une erreur inattendue : ${(error as Error).name}`)
      })
      worker.on('exit', () => {
        delete entry.worker
        resolve(answer ?? { error: 'L’export s’est arrêté avant la fin.' })
      })
    })
    if (entry.isCancelled) return
    if ('error' in message) {
      entry.job = { id, format, state: 'failed', message: message.error }
      await rm(this.#folder(id), { recursive: true, force: true }).catch(() => {})
      return
    }
    entry.job = { id, format, state: 'ready', result: message.result }
    entry.timer = setTimeout(() => {
      if (this.#entries.get(treeId) === entry) void this.discard(treeId).catch(() => {})
    }, LIFETIME)
    entry.timer.unref()
  }
}
