import { type Context, Hono } from 'hono'
import type { SessionInfo } from '../core/sharing/account.ts'
import { EditError } from '../core/edit/edit.ts'
import { PrintError } from '../core/print/print.ts'
import { controlAccess } from './api/access.ts'
import { addAccountRoutes } from './api/account.ts'
import { addActRoutes } from './api/acts.ts'
import { addCheckRoutes } from './api/checks.ts'
import { addClaudeDoor, addClaudeRoutes } from './api/claude.ts'
import { addDocumentRoutes } from './api/documents.ts'
import { addImportRoutes } from './api/imports.ts'
import { addLinkRoutes } from './api/links.ts'
import { addPeopleRoutes } from './api/people.ts'
import { addPhotoRoutes } from './api/photos.ts'
import { addProposalRoutes } from './api/proposals.ts'
import { addResearchRoutes } from './api/research.ts'
import { type Api, type ApiOptions, createTools } from './api/tools.ts'
import { addTreeRoutes } from './api/trees.ts'
import { AUTH_ROUTES } from './auth/auth.ts'
import { isLoopback } from './config.ts'
import { ImportConflict } from './imports/jobs.ts'
import { PrinterBusy } from './pdf/printer.ts'
import { PhotoError } from './photo-files.ts'
import { openAllTrees } from './trees/access.ts'
import { hasOwnSpace, readContact } from './trees/queries.ts'
import { TreeSearch } from './trees/search.ts'

const QUERY_MAX = 200

/** Un intermédiaire signale qu'il relaie la demande d'une autre machine. */
const PROXY_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip']

const CLAUDE_ORIGIN = 'https://claude.ai'
const CLAUDE_ROUTES = /^(\/api)?\/(mcp|oauth\/(token|register))$/

export function createApi(options: ApiOptions) {
  const api: Api = new Hono()
  const tools = createTools(options)
  const { db, login, backups, shields } = tools
  const search = new TreeSearch(db, shields)

  // Une page d'un autre site ne doit pas pouvoir agir sur l'application ouverte dans le navigateur.
  api.use(async (c, next) => {
    const origin = c.req.header('origin')
    if (!['GET', 'HEAD'].includes(c.req.method) && origin !== undefined) {
      const host = URL.parse(origin)?.host
      // Ces portes ne lisent aucun cookie : le navigateur n'y prête ses droits à personne.
      const isClaude = origin === CLAUDE_ORIGIN && CLAUDE_ROUTES.test(c.req.path)
      if (!isClaude && (!host || host !== c.req.header('host'))) return c.json({ error: 'Requête refusée : elle vient d’un autre site.' }, 403)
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
  api.get('/session', async (c) => {
    const session = await readSession(c)
    return c.json<SessionInfo>({ mode: login.mode, isSignedIn: session !== undefined, isOwner: session !== undefined && hasOwnSpace(db, session.userId) })
  })
  // Affiché sur la page publique de confidentialité, à la demande du propriétaire.
  api.get('/contact', (c) => c.json(readContact(db)))
  api.get('/health/backup', (c) => {
    if (!backups) return c.json({ error: 'Les sauvegardes ne sont pas configurées.' }, 404)
    const report = backups.report()
    return c.json(report, report.status === 'ok' ? 200 : 503)
  })
  addClaudeDoor(api, tools)

  // Tout ce qui suit demande d'être connecté.
  api.use(async (c, next) => {
    const session = await readSession(c)
    if (!session) return c.json({ error: 'Connexion nécessaire.' }, 401)
    c.set('userId', session.userId)
    if (session.sessionId !== undefined) c.set('sessionId', session.sessionId)
    await next()
  })

  addAccountRoutes(api, tools)
  addClaudeRoutes(api, tools)
  // Recherche dans tous les arbres de l'utilisateur. Celle de l'arbre actif se fait dans le navigateur.
  api.get('/search', (c) => c.json(search.find(openAllTrees(db, c.get('userId')), (c.req.query('q') ?? '').slice(0, QUERY_MAX))))

  // Toute route d'un arbre s'ajoute après cette barrière, jamais avant.
  api.use('/trees/:treeId', controlAccess(db))
  api.use('/trees/:treeId/*', controlAccess(db))
  addTreeRoutes(api, tools)
  addPeopleRoutes(api, tools)
  addPhotoRoutes(api, tools)
  addActRoutes(api, tools)
  addCheckRoutes(api, tools)
  addLinkRoutes(api, tools)
  addResearchRoutes(api, tools)
  addProposalRoutes(api, tools)
  addDocumentRoutes(api, tools)
  addImportRoutes(api, tools)

  api.onError((error, c) => {
    if (error instanceof PhotoError) return c.json({ error: error.message }, 400)
    if (error instanceof PrintError) return c.json({ error: error.message }, 400)
    if (error instanceof PrinterBusy) return c.json({ error: error.message }, 503)
    if (error instanceof EditError) return c.json({ error: error.message }, 400)
    if (error instanceof ImportConflict) return c.json({ error: error.message }, 409)
    // Le message d'origine peut citer des données : seul le type d'erreur est journalisé.
    console.error(`Erreur inattendue : ${error.name} ${(error as NodeJS.ErrnoException).code ?? ''}`)
    return c.json({ error: 'Une erreur inattendue est survenue. Rien n’a été modifié.' }, 500)
  })
  return api
}
