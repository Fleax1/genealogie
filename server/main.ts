import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { APP_NAME } from '../core/app.ts'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { lockDataFolder } from './lock.ts'
import { whenFree } from './db/database.ts'
import { startServices } from './start.ts'
import { forgetExpired } from './trees/writer/accounts.ts'

const prepare = async () => {
  const config = readConfig(process.env)
  const release = await lockDataFolder(config.dataDir)
  return { config, release }
}
const { config, release } = await prepare().catch((error: Error) => {
  console.error(error.message)
  process.exit(1)
})
const { access, backup, dataDir } = config
const { api, db, backups } = await startServices(dataDir, { access, backup })

const app = createApp({
  dataDir,
  webDir: join(import.meta.dirname, '../dist/web'),
  api,
  publicUrl: access.mode === 'google' ? access.publicUrl : undefined,
  version: process.env.APP_VERSION,
})

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, () => {
  const host = config.host === '127.0.0.1' ? 'localhost' : config.host
  console.log(`${APP_NAME} : ${access.mode === 'google' ? access.publicUrl : `http://${host}:${config.port}`}`)
  backups?.start()
})

// Aussi au démarrage, dans startServices.
setInterval(() => void whenFree(() => forgetExpired(db)).catch(() => console.error('Ménage des invitations impossible')), 24 * 3600 * 1000).unref()

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.error(`Le port ${config.port} est déjà utilisé. Choisis-en un autre avec PORT dans .env.`)
  process.exit(1)
})

// Dans un conteneur, Node ne s'arrête pas de lui-même sur ces signaux.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    backups?.stop()
    server.close(() => {
      db.$client.close()
      release()
      process.exit(0)
    })
    if ('closeIdleConnections' in server) server.closeIdleConnections()
    setTimeout(() => process.exit(0), 5000).unref()
  })
}
