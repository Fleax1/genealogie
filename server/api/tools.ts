import { type Context, Hono } from 'hono'
import { isOwner, seesProposals } from '../../core/sharing/sharing.ts'
import type { EditAnswer, TreeSummary } from '../../core/tree/trees.ts'
import type { Auth } from '../auth/auth.ts'
import type { BackupService } from '../backup/service.ts'
import { ClaudeAuthorizations } from '../claude/authorization.ts'
import { download as downloadFile, type Download } from '../claude/download.ts'
import type { AppDatabase } from '../db/database.ts'
import type { ExportJobs } from '../exports/jobs.ts'
import type { ImportJobs } from '../imports/jobs.ts'
import type { Printer } from '../pdf/printer.ts'
import { keepPhotos } from '../photo-files.ts'
import type { TreeScope } from '../trees/access.ts'
import { countPending } from '../trees/proposals.ts'
import { hasOwnSpace, isAdmin, readTree } from '../trees/queries.ts'
import { Shields } from '../trees/shields.ts'
import type { EditOutcome } from '../trees/writer/records.ts'

export interface ApiOptions {
  db: AppDatabase
  dataDir: string
  jobs: ImportJobs
  exports: ExportJobs
  printer: Printer
  login: Login
  backups?: BackupService | undefined
  /** Remplacé dans les tests, qui ne sortent pas sur Internet. */
  download?: Download | undefined
}

/** « local » : le propriétaire est toujours connecté, mais seul son ordinateur est servi. */
export type Login = { mode: 'local'; owner: string } | { mode: 'google'; auth: Auth; publicUrl: string }

interface Variables {
  userId: string
  /** Absente sans connexion. */
  sessionId?: string
  scope: TreeScope
}

export type Api = Hono<{ Variables: Variables }>
export type ApiContext = Context<{ Variables: Variables }>
/** Barrière posée devant une route. */
export type Handler = (c: ApiContext, next: () => Promise<void>) => Promise<Response | void>

export type ApiTools = ReturnType<typeof createTools>

/** Ce que les routes partagent. */
export function createTools({ download = downloadFile, ...options }: ApiOptions) {
  const { db, dataDir, jobs, login } = options
  const shields = new Shields()
  // L'aperçu d'un import cite des personnes : il n'est pas pour les invités.
  const summary = (scope: TreeScope): TreeSummary => ({ ...readTree(db, scope, shields), proposals: seesProposals(scope) ? countPending(db, scope) : 0, job: isOwner(scope) ? jobs.get(scope) : null })

  const isHidden = (scope: TreeScope, personId: number | undefined) => personId !== undefined && (shields.of(db, scope)?.hidden.has(personId) ?? false)

  /** Fermé aux simples invités. */
  const ownerOnly: Handler = async (c, next) => {
    if (!hasOwnSpace(db, c.get('userId'))) return c.json({ error: 'Seul le propriétaire de l’application peut faire cela.' }, 403)
    await next()
  }
  /** Réglages de l'application entière : seulement les adresses réglées sur le serveur. */
  const adminOnly: Handler = async (c, next) => {
    if (!isAdmin(db, c.get('userId'))) return c.json({ error: 'Seul le propriétaire de l’application peut faire cela.' }, 403)
    await next()
  }

  /** Réponse à une modification ou à une annulation. */
  const answerEdit = (c: ApiContext, outcome: EditOutcome, stale: string, scope = c.get('scope')) => {
    if (outcome.state === 'missing') return c.json({ error: 'Cette fiche n’est plus dans l’arbre.' }, 404)
    if (outcome.state === 'stale') return c.json({ error: stale }, 409)
    return c.json<EditAnswer>({
      tree: summary(scope),
      changeId: outcome.state === 'done' ? outcome.changeId : null,
      ...(outcome.state === 'done' && outcome.personId != null && { personId: outcome.personId }),
      ...(outcome.state === 'done' && outcome.actId !== undefined && { actId: outcome.actId }),
    })
  }
  /** Un import remplace tout l'arbre : une saisie faite pendant qu'il se prépare serait perdue sans être annoncée. */
  const refuseDuringImport: Handler = async (c, next) => {
    const job = jobs.get(c.get('scope'))
    if (job && job.state !== 'failed') return c.json({ error: 'Un import est en cours pour cet arbre. Termine-le ou annule-le avant de modifier une fiche.' }, 409)
    await next()
  }

  const savePhotos = (scope: TreeScope, contents: readonly Uint8Array[], write: (names: string[]) => EditOutcome): Promise<EditOutcome> =>
    keepPhotos({ dataDir, treeId: scope.treeId }, contents, write, ({ state }) => state === 'done')

  const authorizations = login.mode === 'google' ? new ClaudeAuthorizations(db, login.publicUrl) : undefined
  return { ...options, download, shields, summary, isHidden, ownerOnly, adminOnly, answerEdit, refuseDuringImport, savePhotos, authorizations }
}
