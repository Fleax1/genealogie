import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { Hono, type Context } from 'hono'
import { compress } from 'hono/compress'
import type { AccountInfo, SessionInfo } from '../core/account.ts'
import { isMissingField } from '../core/missing.ts'
import {
  isTreeColor,
  isTreeStatus,
  readTreeName,
  type ImportAnswers,
  type TreeSummary,
} from '../core/trees.ts'
import { AUTH_ROUTES, type Auth } from './auth/auth.ts'
import type { BackupService } from './backup/service.ts'
import { isLoopback } from './config.ts'
import { whenFree, type AppDatabase } from './db/database.ts'
import { ImportConflict, type ImportJobs } from './imports/jobs.ts'
import { openAllTrees, openTree, type TreeScope } from './trees/access.ts'
import { dataPaths, displayedType, MEDIA_FOLDER, tidyTreeFiles } from './files.ts'
import { readCompactTree, readMediaFile, readPersonDetails } from './trees/person-queries.ts'
import { readAccount, readReport, readTree } from './trees/queries.ts'
import { TreeSearch } from './trees/search.ts'
import { createTree, deleteTree, markField, revokeSessions, updateTree, type TreeChange } from './trees/writer.ts'

export interface ApiOptions {
  db: AppDatabase
  dataDir: string
  jobs: ImportJobs
  login: Login
  backups?: BackupService | undefined
}

/** « local » : le propriétaire est toujours connecté, mais seul son ordinateur est servi. */
export type Login = { mode: 'local'; owner: string } | { mode: 'google'; auth: Auth }

/** Un intermédiaire signale qu'il relaie la demande d'une autre machine. */
const PROXY_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip']

const FILE_NAME_MAX = 200
const QUERY_MAX = 200

const readId = (text: string): number | undefined => (/^\d{1,15}$/.test(text) ? Number(text) : undefined)

/** Nom d'origine, sans son dossier, pour l'en-tête Content-Disposition. */
const encodeFileName = (path: string) =>
  encodeURIComponent((path.split(/[\\/]/).at(-1) ?? 'fichier').toWellFormed()).replace(/['()*]/g, (one) => `%${one.charCodeAt(0).toString(16)}`)

async function readJson(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => undefined)
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
}

/** Lit les champs présents. undefined si l'un d'eux est invalide. */
function readChange(body: Record<string, unknown>): TreeChange | undefined {
  const change: TreeChange = {}
  if (body.name !== undefined) {
    const name = readTreeName(body.name)
    if (name === undefined) return undefined
    change.name = name
  }
  if (body.color !== undefined) {
    if (!isTreeColor(body.color)) return undefined
    change.color = body.color
  }
  if (body.status !== undefined) {
    if (!isTreeStatus(body.status)) return undefined
    change.status = body.status
  }
  if (body.rootId !== undefined) {
    if (!Number.isSafeInteger(body.rootId)) return undefined
    change.rootId = body.rootId as number
  }
  return change
}

function readAnswers(value: unknown): ImportAnswers | undefined {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null) return undefined
  const entries = Object.entries(value)
  return entries.every(([, answer]) => answer === null || typeof answer === 'string') ? (Object.fromEntries(entries) as ImportAnswers) : undefined
}

interface Variables {
  userId: string
  /** Absente sans connexion. */
  sessionId?: string
  scope: TreeScope
}

export function createApi({ db, dataDir, jobs, login, backups }: ApiOptions) {
  const api = new Hono<{ Variables: Variables }>()
  const search = new TreeSearch(db)
  const summary = (scope: TreeScope): TreeSummary => ({ ...readTree(db, scope), job: jobs.get(scope) })

  // Une page d'un autre site ne doit pas pouvoir agir sur l'application ouverte dans le navigateur.
  api.use(async (c, next) => {
    const origin = c.req.header('origin')
    if (!['GET', 'HEAD'].includes(c.req.method) && origin !== undefined) {
      const host = URL.parse(origin)?.host
      if (!host || host !== c.req.header('host')) return c.json({ error: 'Requête refusée : elle vient d’un autre site.' }, 403)
    }
    c.header('Cache-Control', 'no-store')
    await next()
  })

  // Dernière barrière du mode sans connexion : il ne répond jamais derrière un nom de domaine ou un proxy.
  if (login.mode === 'local') {
    api.use(async (c, next) => {
      const isRelayed = PROXY_HEADERS.some((name) => c.req.header(name) !== undefined)
      if (isRelayed || !isLoopback(new URL(c.req.url).hostname)) {
        return c.json({ error: 'Sans connexion Google, l’application ne répond qu’à cet ordinateur.' }, 403)
      }
      await next()
    })
  }

  const readSession = async (c: Context): Promise<{ userId: string; sessionId?: string } | undefined> => {
    if (login.mode === 'local') return { userId: login.owner }
    const found = await login.auth.api.getSession({ headers: c.req.raw.headers })
    return found ? { userId: found.user.id, sessionId: found.session.id } : undefined
  }

  // Routes ouvertes sans connexion. Elles ne donnent aucune donnée d'arbre.
  if (login.mode === 'google') {
    for (const [method, path] of AUTH_ROUTES) api.on(method, path, (c) => login.auth.handler(c.req.raw))
  }
  api.get('/session', async (c) => c.json<SessionInfo>({ mode: login.mode, isSignedIn: (await readSession(c)) !== undefined }))
  api.get('/health/backup', (c) => {
    if (!backups) return c.json({ error: 'Les sauvegardes ne sont pas configurées.' }, 404)
    const report = backups.report()
    return c.json(report, report.status === 'ok' ? 200 : 503)
  })

  // Tout ce qui suit demande d'être connecté.
  api.use(async (c, next) => {
    const session = await readSession(c)
    if (!session) return c.json({ error: 'Connexion nécessaire.' }, 401)
    c.set('userId', session.userId)
    if (session.sessionId !== undefined) c.set('sessionId', session.sessionId)
    await next()
  })

  api.get('/account', (c) => {
    const sessionId = c.get('sessionId')
    if (sessionId === undefined) return c.json({ error: 'Il n’y a pas de compte sans connexion.' }, 404)
    return c.json<AccountInfo>({ ...readAccount(db, c.get('userId'), sessionId), backup: backups?.report() ?? null })
  })
  // Déconnecte un appareil, ou tous les autres que celui en cours.
  api.delete('/account/devices/:id', async (c) => {
    const isDone = await whenFree(() => revokeSessions(db, c.get('userId'), { id: c.req.param('id') }))
    return isDone ? c.body(null, 204) : c.json({ error: 'Cet appareil n’est plus connecté.' }, 404)
  })
  api.delete('/account/devices', async (c) => {
    const sessionId = c.get('sessionId')
    if (sessionId !== undefined) await whenFree(() => revokeSessions(db, c.get('userId'), { except: sessionId }))
    return c.body(null, 204)
  })

  // Contrôle d'accès de toutes les routes d'un arbre, présentes et à venir.
  const control = async (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => {
    const id = c.req.param('treeId') ?? ''
    const scope = /^\d{1,15}$/.test(id) ? openTree(db, c.get('userId'), Number(id)) : undefined
    if (!scope) return c.json({ error: 'Cet arbre n’existe pas.' }, 404)
    c.set('scope', scope)
    await next()
  }
  api.use('/trees/:treeId', control)
  api.use('/trees/:treeId/*', control)

  api.get('/trees', (c) => c.json(openAllTrees(db, c.get('userId')).map(summary)))

  api.post('/trees', async (c) => {
    const { name, color, status = 'active' } = readChange(await readJson(c)) ?? {}
    if (name === undefined || color === undefined) return c.json({ error: 'Donne un nom et une couleur à l’arbre.' }, 400)
    const id = await whenFree(() => createTree(db, c.get('userId'), { name, color, status }))
    return c.json(summary(openTree(db, c.get('userId'), id)!), 201)
  })

  api.get('/trees/:treeId', (c) => c.json(summary(c.get('scope'))))

  api.patch('/trees/:treeId', async (c) => {
    const change = readChange(await readJson(c))
    if (!change || Object.keys(change).length === 0) return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const isDone = await whenFree(() => updateTree(db, c.get('scope'), change))
    return isDone ? c.json(summary(c.get('scope'))) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 400)
  })

  api.delete('/trees/:treeId', async (c) => {
    const scope = c.get('scope')
    await jobs.cancel(scope)
    await whenFree(() => deleteTree(db, scope))
    await tidyTreeFiles(dataDir, scope.treeId, [])
    return c.body(null, 204)
  })

  // Tout l'arbre d'un coup : la réponse est compressée, elle pèse plusieurs mégaoctets sur un grand arbre.
  api.get('/trees/:treeId/compact', compress(), (c) => c.json(readCompactTree(db, c.get('scope')) ?? null))

  api.get('/trees/:treeId/people/:personId', (c) => {
    const id = readId(c.req.param('personId'))
    const details = id === undefined ? undefined : readPersonDetails(db, c.get('scope'), id)
    return details ? c.json(details) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 404)
  })

  // Information « sans objet » : PUT la marque, DELETE retire la marque.
  api.on(['PUT', 'DELETE'], '/trees/:treeId/people/:personId/exemptions/:field', async (c) => {
    const [id, field] = [readId(c.req.param('personId')), c.req.param('field')]
    if (!isMissingField(field)) return c.json({ error: 'Cette information n’existe pas.' }, 400)
    const isDone = id !== undefined && (await whenFree(() => markField(db, c.get('scope'), id, field, c.req.method === 'PUT')))
    return isDone ? c.body(null, 204) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 404)
  })

  api.get('/trees/:treeId/media/:recordId/:position', async (c) => {
    const [recordId, position] = [readId(c.req.param('recordId')), readId(c.req.param('position'))]
    const scope = c.get('scope')
    const file = recordId === undefined || position === undefined ? undefined : readMediaFile(db, scope, recordId, position)
    const path = file && join(dataPaths(dataDir).import(scope.treeId, file.folder), MEDIA_FOLDER, file.storedName)
    const size = path && (await stat(path).catch(() => undefined))?.size
    if (!file || !path || size === undefined) return c.json({ error: 'Ce fichier n’est pas dans l’arbre.' }, 404)

    // Le navigateur garde l'image, mais redemande à chaque fois : les droits sont donc toujours vérifiés.
    const tag = `"${file.folder}-${file.storedName}"`
    c.header('Cache-Control', 'private, no-cache')
    c.header('ETag', tag)
    c.header('X-Content-Type-Options', 'nosniff')
    if (c.req.header('if-none-match') === tag) return c.body(null, 304)
    const type = displayedType(file.storedName)
    c.header('Content-Type', type ?? 'application/octet-stream')
    c.header('Content-Length', String(size))
    c.header('Content-Disposition', `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeFileName(file.path)}`)
    return c.body(Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>)
  })

  // Recherche dans tous les arbres de l'utilisateur. Celle de l'arbre actif se fait dans le navigateur.
  api.get('/search', (c) => c.json(search.find(openAllTrees(db, c.get('userId')), (c.req.query('q') ?? '').slice(0, QUERY_MAX))))

  api.get('/trees/:treeId/report', (c) => c.json(readReport(db, c.get('scope')) ?? null))

  // Le corps est le fichier brut. Son nom, qui peut citer une famille, sert seulement à l'affichage.
  api.post('/trees/:treeId/import', async (c) => {
    const fileName = (c.req.query('name') ?? '').trim().slice(0, FILE_NAME_MAX) || 'Fichier sans nom'
    if (c.req.header('content-type') !== 'application/octet-stream' || !c.req.raw.body) {
      return c.json({ error: 'Aucun fichier reçu.' }, 400)
    }
    await jobs.start(c.get('scope'), fileName, Readable.fromWeb(c.req.raw.body as ReadableStream))
    return c.json(summary(c.get('scope')), 202)
  })

  api.post('/trees/:treeId/import/confirm', async (c) => {
    const answers = readAnswers((await readJson(c)).answers)
    if (!answers) return c.json({ error: 'Réponses non valides.' }, 400)
    jobs.confirm(c.get('scope'), answers)
    return c.json(summary(c.get('scope')), 202)
  })

  api.delete('/trees/:treeId/import', async (c) => {
    await jobs.cancel(c.get('scope'))
    return c.json(summary(c.get('scope')))
  })

  api.onError((error, c) => {
    if (error instanceof ImportConflict) return c.json({ error: error.message }, 409)
    // Le message d'origine peut citer des données : seul le type d'erreur est journalisé.
    console.error(`Erreur inattendue : ${error.name} ${(error as NodeJS.ErrnoException).code ?? ''}`)
    return c.json({ error: 'Une erreur inattendue est survenue. Rien n’a été modifié.' }, 500)
  })
  return api
}
