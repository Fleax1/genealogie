import { randomBytes } from 'node:crypto'
import { EditError } from '../../core/edit/edit.ts'
import type { AppDatabase } from '../db/database.ts'
import { checkActFile, keepPhotos, PhotoError, sniffType } from '../photo-files.ts'
import { openClaudeTrees, type TreeScope } from '../trees/access.ts'
import { attachToProposal } from '../trees/writer/proposals.ts'
import { ToolError } from './answers.ts'
import { DownloadError, type Download } from './download.ts'

/**
 * Images et PDF que Claude joint à ses propositions. Les connecteurs ajoutés à la main ne reçoivent pas de fichier : il donne
 * l'adresse web de l'image, ou l'envoie lui-même à une adresse faite pour ce seul envoi.
 */

/** Durée d'une adresse d'envoi. */
export const UPLOAD_MINUTES = 15
const MAX_OPEN = 200
/** Téléchargements en même temps : chacun tient en mémoire. */
const MAX_DOWNLOADS = 4

interface Upload {
  linkId: string
  treeId: number
  proposalId: number
  expiresAt: number
}
export type Downloaded = { content: Uint8Array } | { problem: string }

const NOT_WAITING = 'Cette source n’est plus en attente. Donne le proposalId d’une de tes propositions faites avec propose_source.'

export class ClaudeFiles {
  readonly #uploads = new Map<string, Upload>()
  #running = 0
  readonly #db: AppDatabase
  readonly #dataDir: string
  readonly #download: Download

  constructor(db: AppDatabase, dataDir: string, download: Download) {
    this.#db = db
    this.#dataDir = dataDir
    this.#download = download
  }

  /** Télécharge un acte. Un refus n'est pas une panne : la proposition peut se faire sans image. */
  async fetch(address: string): Promise<Downloaded> {
    if (this.#running >= MAX_DOWNLOADS) return { problem: 'L’application télécharge déjà d’autres fichiers. Réessaie dans un moment.' }
    this.#running++
    try {
      const content = await this.#download(address)
      if (sniffType(content) === undefined && /^\s*</.test(Buffer.from(content.subarray(0, 200)).toString('utf8').replace(/^\uFEFF/, ''))) {
        return { problem: 'Cette adresse mène à une page web, pas à une image. Cherche l’adresse directe du fichier.' }
      }
      checkActFile(content)
      return { content }
    } catch (error) {
      if (error instanceof DownloadError || error instanceof PhotoError) return { problem: error.message }
      throw error
    } finally {
      this.#running--
    }
  }

  /** Range ces fichiers le temps d'écrire la proposition qui les cite. */
  keep<T>({ treeId }: TreeScope, contents: readonly Uint8Array[], write: (names: string[]) => T): Promise<T> {
    return keepPhotos({ dataDir: this.#dataDir, treeId, check: checkActFile }, contents, write, () => true)
  }

  /** Joint un fichier à une source déjà proposée. Renvoie le nombre de fichiers qu'elle porte. */
  attach(scope: TreeScope, proposalId: number, content: Uint8Array): Promise<number> {
    return this.keep(scope, [content], (names) => {
      const total = attachToProposal(this.#db, scope, proposalId, names)
      if (total === undefined) throw new ToolError(NOT_WAITING)
      return total
    })
  }

  /** Ouvre une adresse d'envoi pour un fichier et une proposition. Un redémarrage la ferme. */
  open(linkId: string, { treeId }: TreeScope, proposalId: number, now = Date.now()): string {
    // Vérifie qu'elle peut recevoir un fichier, sans rien y joindre.
    const scope = this.#scopeOf({ linkId, treeId })
    if (!scope || attachToProposal(this.#db, scope, proposalId, []) === undefined) throw new ToolError(NOT_WAITING)
    for (const [token, { expiresAt }] of this.#uploads) if (expiresAt <= now || this.#uploads.size >= MAX_OPEN) this.#uploads.delete(token)
    const token = randomBytes(32).toString('base64url')
    this.#uploads.set(token, { linkId, treeId, proposalId, expiresAt: now + UPLOAD_MINUTES * 60_000 })
    return token
  }

  /** Reçoit le fichier. L'adresse ne sert plus ensuite, sauf si le fichier est refusé. */
  async receive(token: string, content: Uint8Array, now = Date.now()): Promise<{ status: 200 | 400 | 404; body: { files: number } | { error: string } }> {
    const upload = this.#uploads.get(token)
    this.#uploads.delete(token)
    // Les droits sont relus : la connexion a pu être coupée depuis.
    const scope = upload && upload.expiresAt > now ? this.#scopeOf(upload) : undefined
    if (!upload || !scope) return { status: 404, body: { error: 'Cette adresse d’envoi a expiré ou a déjà servi. Demandes-en une autre avec create_upload_link.' } }
    try {
      return { status: 200, body: { files: await this.attach(scope, upload.proposalId, content) } }
    } catch (error) {
      if (!(error instanceof PhotoError || error instanceof EditError || error instanceof ToolError)) throw error
      this.#uploads.set(token, upload)
      return { status: 400, body: { error: error.message } }
    }
  }

  readonly #scopeOf = ({ linkId, treeId }: Pick<Upload, 'linkId' | 'treeId'>) => openClaudeTrees(this.#db, linkId).find((one) => one.treeId === treeId)
}
