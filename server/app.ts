import { join } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { compress } from 'hono/compress'
import { secureHeaders } from 'hono/secure-headers'
import type { HealthReport } from '../core/app.ts'
import { AUTHORIZE_PAGE } from '../core/proposals/claude-authorization.ts'
import type { createApi } from './api.ts'
import { discoveryDocument } from './claude/authorization.ts'
import { isStorageWritable } from './storage.ts'

export interface AppOptions {
  dataDir: string
  webDir: string
  /** Routes des arbres. Absentes, seules la page et la route de santé répondent. */
  api?: ReturnType<typeof createApi>
  /** Adresse publique, si l'application est en ligne. En https, le navigateur refuse alors de revenir à http. */
  publicUrl?: string | undefined
  /** Commit dont l'image est issue, lu par le déploiement automatique. */
  version?: string | undefined
}

const pageHeaders = (isSecure: boolean, isPopup = false) =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      // Nuxt UI place ses couleurs dans une balise <style>.
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
    strictTransportSecurity: isSecure ? 'max-age=31536000' : false,
    xFrameOptions: 'DENY',
    referrerPolicy: 'same-origin',
    // claude.ai ouvre la page d'autorisation dans une fenêtre à part, et doit la retrouver au retour.
    crossOriginOpenerPolicy: isPopup ? 'unsafe-none' : 'same-origin',
  })

export function createApp({ dataDir, webDir, api, publicUrl, version }: AppOptions): Hono {
  const app = new Hono()

  // Les en-têtes de page ne concernent pas l'API : ils gêneraient l'affichage d'un PDF.
  const isSecure = publicUrl?.startsWith('https:') === true
  const [headers, popupHeaders] = [pageHeaders(isSecure), pageHeaders(isSecure, true)]
  app.use('*', (c, next) => (c.req.path.startsWith('/api/') ? next() : (c.req.path === AUTHORIZE_PAGE ? popupHeaders : headers)(c, next)))
  // Même public, le site n'a rien à faire dans un moteur de recherche.
  app.use('*', async (c, next) => {
    await next()
    c.header('X-Robots-Tag', 'noindex, nofollow')
  })

  app.get('/api/health', async (c) => {
    const writable = await isStorageWritable(dataDir)
    const state = writable ? 'ok' : 'error'
    const report: HealthReport = { status: state, storage: state, ...(version && { version }) }
    return c.json(report, writable ? 200 : 503)
  })
  if (api) app.route('/api', api)
  app.all('/api/*', (c) => c.json({ error: 'Route inconnue' }, 404))

  // Ce que claude.ai lit avant de demander l'accès. Tout le reste est absent, plutôt que remplacé par la page d'accueil.
  app.get('/.well-known/*', (c) => {
    const found = publicUrl === undefined ? undefined : discoveryDocument(c.req.path, publicUrl)
    return found ? c.json(found) : c.json({ error: 'Adresse inconnue' }, 404)
  })

  // Listes de lieux et contours de la carte : lourds, toujours les mêmes, et cinq fois plus petits compressés.
  app.use('/carte/*', compress(), async (c, next) => {
    await next()
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=86400')
  })
  // Sans consigne, un navigateur garde la page un moment, et montrerait une ancienne version après une mise en ligne.
  app.use('*', async (c, next) => {
    await next()
    if (c.res.headers.get('Content-Type')?.startsWith('text/html')) c.header('Cache-Control', 'no-cache')
  })
  app.use('*', serveStatic({ root: webDir }))
  // Un fichier généré absent reste une erreur 404, pas la page d'accueil.
  for (const files of ['/assets/*', '/carte/*', '/icones/*']) app.get(files, (c) => c.text('Fichier introuvable', 404))
  // Application monopage : toute autre adresse reçoit la page.
  app.get('*', serveStatic({ path: join(webDir, 'index.html') }))

  return app
}
