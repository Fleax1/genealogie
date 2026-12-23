import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Worker } from 'node:worker_threads'
import { GedcomError } from '../../core/gedcom/model.ts'
import type { ImportAnswers, ImportChoices, ImportJob, MergeItem, MergeKind, MergePage } from '../../core/tree/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import { dataPaths, SOURCE_FILE, tidyTreeFiles } from '../files.ts'
import type { TreeScope } from '../trees/access.ts'
import { readTreeFiles } from '../trees/photos.ts'
import { readCurrentImport } from '../trees/queries.ts'
import { explainImportError } from './errors.ts'
import type { ImportRequest } from './run-import.ts'
import type { WorkerMessage } from './worker.ts'

/** Taille maximale d'un fichier envoyé, en octets. */
export const MAX_UPLOAD_SIZE = 2 * 1024 ** 3

export class ImportConflict extends Error {}

/** Fichier sans personne, d'où part un arbre commencé dans l'application. */
const EMPTY_FILE = '0 HEAD\n1 GEDC\n2 VERS 7.0\n0 TRLR\n'

interface Entry {
  scope: TreeScope
  job: ImportJob
  request: ImportRequest
  /** Points à regarder avant de confirmer. Ils ne partent que par page : un gros arbre en a des milliers. */
  items: MergeItem[]
  isCancelled: boolean
  worker?: Worker
  upload?: AbortController
  /** Fin du travail en cours : réception du fichier ou import. */
  finished: Promise<void>
}

/** Imports en cours, un par arbre. Ils passent l'un après l'autre pour ménager la mémoire. */
export class ImportJobs {
  readonly #db: AppDatabase
  readonly #dataDir: string
  readonly #entries = new Map<number, Entry>()
  #queue: Promise<void> = Promise.resolve()

  constructor(db: AppDatabase, dataDir: string) {
    this.#db = db
    this.#dataDir = dataDir
  }

  get({ treeId }: TreeScope): ImportJob | null {
    return this.#entries.get(treeId)?.job ?? null
  }

  /** Reçoit un fichier, puis lance sa lecture en arrière-plan. Se termine quand le fichier est reçu. */
  async start(scope: TreeScope, fileName: string, content: Readable): Promise<void> {
    const previous = this.#entries.get(scope.treeId)
    if (previous && ['queued', 'running'].includes(previous.job.state)) {
      content.resume()
      throw new ImportConflict('Un import est déjà en cours pour cet arbre.')
    }
    const folder = randomUUID()
    const received = Promise.withResolvers<void>()
    const upload = new AbortController()
    const entry: Entry = {
      scope,
      job: { fileName, state: 'running', step: 'receiving' },
      request: {
        dataDir: this.#dataDir, treeId: scope.treeId, userId: scope.userId, folder, fileName,
        fileHash: '', fileSize: 0, isConfirmed: false, answers: {}, choices: {}, isReturn: false,
      },
      items: [],
      isCancelled: false,
      upload,
      finished: received.promise,
    }
    // La place est prise avant toute attente : deux envois simultanés ne se croisent pas.
    this.#entries.set(scope.treeId, entry)
    if (previous) await this.#discardFiles(previous)

    const staged = this.#stagedFolder(entry)
    const hash = createHash('sha256')
    const control = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        entry.request.fileSize += chunk.length
        if (entry.request.fileSize > MAX_UPLOAD_SIZE) {
          done(new GedcomError('Ce fichier est trop volumineux : la limite est de 2 Go.'))
          return
        }
        hash.update(chunk)
        done(null, chunk)
      },
    })
    try {
      await mkdir(staged, { recursive: true })
      await pipeline(content, control, createWriteStream(join(staged, SOURCE_FILE)), { signal: upload.signal })
      entry.request.fileHash = hash.digest('hex')
      if (!entry.isCancelled) this.#enqueue(entry)
    } catch (error) {
      await this.#discardFiles(entry)
      if (!entry.isCancelled) entry.job = { fileName, state: 'failed', message: explainUpload(error) }
    } finally {
      delete entry.upload
      received.resolve()
    }
  }

  /**
   * Prépare un arbre sans fichier : il part d'un GEDCOM vide, importé comme les autres. Versions, sauvegardes et réimport
   * n'ont ainsi rien de particulier à prévoir. Sans effet si l'arbre a déjà un contenu.
   */
  async startEmpty(scope: TreeScope): Promise<void> {
    if (readCurrentImport(this.#db, scope)) return
    await this.start(scope, '', Readable.from([EMPTY_FILE]))
    const entry = this.#entries.get(scope.treeId)
    await entry?.finished
    // Un import fini se retire de la liste. S'il y est encore, il a échoué, ou un autre fichier est arrivé avant lui.
    if (entry === undefined || this.#entries.get(scope.treeId) !== entry) return
    await this.cancel(scope)
    throw new ImportConflict('L’arbre n’a pas pu être commencé. Réessaie.')
  }

  #waiting(scope: TreeScope): Entry {
    const entry = this.#entries.get(scope.treeId)
    if (entry?.job.state !== 'confirm') throw new ImportConflict('Aucun import n’attend de confirmation.')
    return entry
  }

  /** Refait la comparaison avec ces réponses, sans rien enregistrer. */
  answer(scope: TreeScope, answers: ImportAnswers): void {
    const entry = this.#waiting(scope)
    Object.assign(entry.request, { answers, isConfirmed: false })
    this.#enqueue(entry)
  }

  /** Confirme les changements. L'import peut revenir à l'état « confirm » si une question reste sans réponse. */
  confirm(scope: TreeScope, answers: ImportAnswers, choices: ImportChoices): void {
    const entry = this.#waiting(scope)
    Object.assign(entry.request, { answers, choices, isConfirmed: true })
    this.#enqueue(entry)
  }

  /** Une partie des points à regarder. */
  changes(scope: TreeScope, kind: MergeKind, from: number, size: number): MergePage {
    const items = this.#waiting(scope).items.filter((item) => item.kind === kind)
    return { items: items.slice(from, from + size), total: items.length }
  }

  /** Remet l'arbre comme avant son dernier réimport, en arrière-plan. */
  restore(scope: TreeScope, fileName: string): void {
    const previous = this.#entries.get(scope.treeId)
    if (previous && previous.job.state !== 'failed') throw new ImportConflict('Un import est déjà en cours pour cet arbre.')
    const entry: Entry = {
      scope,
      job: { fileName, state: 'queued' },
      request: {
        dataDir: this.#dataDir, treeId: scope.treeId, userId: scope.userId, folder: randomUUID(), fileName,
        fileHash: '', fileSize: 0, isConfirmed: true, answers: {}, choices: {}, isReturn: true,
      },
      items: [],
      isCancelled: false,
      finished: Promise.resolve(),
    }
    this.#entries.set(scope.treeId, entry)
    this.#enqueue(entry)
  }

  /** Abandonne l'import et efface le fichier reçu. Sans effet s'il n'y en a pas. */
  async cancel(scope: TreeScope): Promise<void> {
    const entry = this.#entries.get(scope.treeId)
    if (!entry) return
    entry.isCancelled = true
    entry.upload?.abort()
    await entry.worker?.terminate()
    // Un import en file d'attente se retire de lui-même quand vient son tour.
    if (entry.job.state !== 'queued') await entry.finished
    await this.#discardFiles(entry)
    if (this.#entries.get(scope.treeId) === entry) this.#entries.delete(scope.treeId)
  }

  #stagedFolder({ request }: Entry): string {
    return join(dataPaths(this.#dataDir).staging, request.folder)
  }

  /** Retire le fichier reçu et tout dossier que la base ne connaît pas. */
  async #discardFiles(entry: Entry): Promise<void> {
    await rm(this.#stagedFolder(entry), { recursive: true, force: true })
    await tidyTreeFiles(this.#dataDir, entry.scope.treeId, readTreeFiles(this.#db, entry.scope.treeId))
  }

  #enqueue(entry: Entry): void {
    const { fileName } = entry.request
    entry.job = { fileName, state: 'queued' }
    entry.finished = this.#queue.then(() => this.#run(entry))
    this.#queue = entry.finished
  }

  async #run(entry: Entry): Promise<void> {
    if (entry.isCancelled) return
    const { fileName } = entry.request
    entry.job = { fileName, state: 'running', step: 'reading' }
    const result = await this.#runWorker(entry)
    if (entry.isCancelled) return
    try {
      if (result.type === 'outcome' && result.outcome.state === 'confirm') {
        entry.items = result.outcome.items
        entry.job = { fileName, state: 'confirm', preview: result.outcome.preview }
        return
      }
      await this.#discardFiles(entry)
    } catch (error) {
      // L'import est fait ou refusé : un ménage raté sera repris au prochain démarrage.
      console.error(`Ménage des fichiers impossible : ${(error as NodeJS.ErrnoException).code ?? 'erreur'}`)
    }
    if (result.type === 'error') entry.job = { fileName, state: 'failed', message: result.message }
    else this.#entries.delete(entry.scope.treeId)
  }

  #runWorker(entry: Entry): Promise<Exclude<WorkerMessage, { type: 'progress' }>> {
    return new Promise((resolve) => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: entry.request })
      entry.worker = worker
      let result: Exclude<WorkerMessage, { type: 'progress' }> | undefined
      worker.on('message', (message: WorkerMessage) => {
        if (message.type !== 'progress') {
          result = message
        } else if (!entry.isCancelled) {
          const { step, done, total } = message
          entry.job = {
            fileName: entry.request.fileName,
            state: 'running',
            step,
            ...(done !== undefined && { done }),
            ...(total !== undefined && { total }),
          }
        }
      })
      worker.on('error', (error) => {
        result ??= { type: 'error', message: explainImportError(error) }
      })
      // Le fil a fermé la base quand il s'arrête : ses fichiers peuvent être rangés.
      worker.on('exit', () => {
        delete entry.worker
        resolve(result ?? { type: 'error', message: 'L’import s’est arrêté avant la fin.' })
      })
    })
  }
}

function explainUpload(error: unknown): string {
  const { code, name } = error as NodeJS.ErrnoException
  if (name === 'AbortError' || code === 'ECONNRESET' || code === 'ERR_STREAM_PREMATURE_CLOSE') {
    return 'L’envoi du fichier a été interrompu.'
  }
  return explainImportError(error)
}
