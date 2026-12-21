import { join } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import type { HealthReport } from '../core/app.ts'
import type { createApi } from './api.ts'
import { isStorageWritable } from './storage.ts'

export interface AppOptions {
  dataDir: string
  webDir: string
  /** Routes des arbres. Absentes, seules la page et la route de santé répondent. */
  api?: ReturnType<typeof createApi>
}

export function createApp({ dataDir, webDir, api }: AppOptions): Hono {
  const app = new Hono()

  app.get('/api/health', async (c) => {
    const writable = await isStorageWritable(dataDir)
    const report: HealthReport = writable
      ? { status: 'ok', storage: 'ok' }
      : { status: 'error', storage: 'error' }
    return c.json(report, writable ? 200 : 503)
  })
  if (api) app.route('/api', api)
  app.all('/api/*', (c) => c.json({ error: 'Route inconnue' }, 404))

  app.use('*', serveStatic({ root: webDir }))
  // Un fichier généré absent reste une erreur 404, pas la page d'accueil.
  app.get('/assets/*', (c) => c.text('Fichier introuvable', 404))
  // Application monopage : toute autre adresse reçoit la page.
  app.get('*', serveStatic({ path: join(webDir, 'index.html') }))

  return app
}
