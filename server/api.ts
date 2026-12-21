import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { Hono, type Context } from 'hono'
import {
  isTreeColor,
  isTreeStatus,
  readTreeName,
  type ImportAnswers,
  type TreeSummary,
} from '../core/trees.ts'
import { whenFree, type AppDatabase } from './db/database.ts'
import { ImportConflict, type ImportJobs } from './imports/jobs.ts'
import { openAllTrees, openTree, type TreeScope } from './trees/access.ts'
import { tidyTreeFiles } from './files.ts'
import { findPeople, readReport, readTree } from './trees/queries.ts'
import { createTree, deleteTree, updateTree, type TreeChange } from './trees/writer.ts'

export interface ApiOptions {
  db: AppDatabase
  dataDir: string
  jobs: ImportJobs
  /** Utilisateur de la requête. Un propriétaire local unique jusqu'au lot 7. */
  userOf: (c: Context) => string | undefined
}

const FILE_NAME_MAX = 200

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

export function createApi({ db, dataDir, jobs, userOf }: ApiOptions) {
  const api = new Hono<{ Variables: { userId: string; scope: TreeScope } }>()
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

  api.use(async (c, next) => {
    const userId = userOf(c)
    if (userId === undefined) return c.json({ error: 'Connexion nécessaire.' }, 401)
    c.set('userId', userId)
    await next()
  })

  // Contrôle d'accès de toutes les routes d'un arbre, présentes et à venir.
  const control = async (c: Context<{ Variables: { userId: string; scope: TreeScope } }>, next: () => Promise<void>) => {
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

  api.get('/trees/:treeId/people', (c) => c.json(findPeople(db, c.get('scope'), c.req.query('q') ?? '')))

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
