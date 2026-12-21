import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { APP_NAME } from '../core/app.ts'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { startServices } from './start.ts'

const config = readConfig(process.env)
const { api, db } = await startServices(config.dataDir)

const app = createApp({
  dataDir: config.dataDir,
  webDir: join(import.meta.dirname, '../dist/web'),
  api,
})

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => {
  const host = config.host === '127.0.0.1' ? 'localhost' : config.host
  console.log(`${APP_NAME} : http://${host}:${config.port}`)
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.error(`Le port ${config.port} est déjà utilisé. Choisis-en un autre avec PORT dans .env.`)
  process.exit(1)
})

// Dans un conteneur, Node ne s'arrête pas de lui-même sur ces signaux.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => {
      db.$client.close()
      process.exit(0)
    })
    if ('closeIdleConnections' in server) server.closeIdleConnections()
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
