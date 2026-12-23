import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { BranchChoice } from '../../core/tree/branch.ts'
import type { ExportFormat } from '../../core/gedcom/export.ts'
import type { ExportJob } from '../../core/tree/trees.ts'
import { dataPaths } from '../files.ts'
import { viewOf, type TreeScope } from '../trees/access.ts'
import { EXPORT_FILE, type ExportRequest } from './run-export.ts'
import type { ExportMessage } from './worker.ts'

/** Durée pendant laquelle un fichier préparé reste à télécharger. */
const LIFETIME = 3600 * 1000

interface Entry {
  treeId: number
  /** Un fichier préparé avec un autre réglage n'est plus servi. */
  view: string
  isBranch: boolean
  job: ExportJob
  isCancelled: boolean
  worker?: Worker
  timer?: NodeJS.Timeout
  finished: Promise<void>
}

/** Un propriétaire et un invité ne partagent jamais un fichier : ils ne voient pas la même chose. */
const keyOf = ({ treeId, userId }: TreeScope) => `${treeId}.${userId}`

/** Fichiers préparés, un par arbre et par personne : le dernier remplace le précédent. Ils passent l'un après l'autre pour ménager la mémoire. */
export class ExportJobs {
  readonly #dataDir: string
  readonly #entries = new Map<string, Entry>()
  #queue: Promise<void> = Promise.resolve()

  constructor(dataDir: string) {
    this.#dataDir = dataDir
  }

  get(scope: TreeScope): ExportJob | null {
    return this.#find(scope)?.job ?? null
  }

  #find(scope: TreeScope): Entry | undefined {
    const entry = this.#entries.get(keyOf(scope))
    return entry?.view === viewOf(scope) ? entry : undefined
  }

  /** Lance la préparation en arrière-plan. */
  async start(scope: TreeScope, format: ExportFormat, branch: BranchChoice): Promise<ExportJob> {
    const [{ treeId, userId }, view] = [scope, viewOf(scope)]
    const key = keyOf(scope)
    const previous = this.#entries.get(key)
    const id = randomUUID()
    const entry: Entry = { treeId, view, isBranch: branch.kind !== 'all' || scope.branch !== undefined, job: { id, format, state: 'running' }, isCancelled: false, finished: Promise.resolve() }
    this.#entries.set(key, entry)
    if (previous) await this.#stop(previous)
    entry.finished = this.#queue.then(() => this.#run(key, entry, { dataDir: this.#dataDir, treeId, userId, view, format, branch, folder: id }))
    this.#queue = entry.finished
    return entry.job
  }

  /** Fichier prêt à être envoyé. */
  file(scope: TreeScope, id: string): { path: string; fileName: string; format: ExportFormat; isBranch: boolean } | undefined {
    const entry = this.#find(scope)
    if (entry?.job.state !== 'ready' || entry.job.id !== id) return undefined
    return { path: join(this.#folder(id), EXPORT_FILE), fileName: entry.job.result.fileName, format: entry.job.format, isBranch: entry.isBranch }
  }

  /** Oublie les fichiers d'un arbre, prêts ou en cours. */
  async discard(treeId: number): Promise<void> {
    for (const [key, entry] of this.#entries) if (entry.treeId === treeId) await this.#forget(key, entry)
  }

  async #forget(key: string, entry: Entry): Promise<void> {
    this.#entries.delete(key)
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

  async #run(key: string, entry: Entry, request: ExportRequest): Promise<void> {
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
      if (this.#entries.get(key) === entry) void this.#forget(key, entry).catch(() => {})
    }, LIFETIME)
    entry.timer.unref()
  }
}
