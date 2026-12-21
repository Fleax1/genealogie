import { resolve } from 'node:path'

export interface Config {
  host: string
  port: number
  dataDir: string
}

export function readConfig(env: Record<string, string | undefined>): Config {
  const rawPort = env.PORT || '3000'
  const port = Number(rawPort)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT doit être un nombre entre 1 et 65535, reçu : « ${rawPort} »`)
  }
  return {
    // Par défaut, seule la machine locale a accès à l'application.
    host: env.HOST || '127.0.0.1',
    port,
    dataDir: resolve(env.DATA_DIR || 'data/app'),
  }
}
