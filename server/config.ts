import { resolve } from 'node:path'
import { isPublicKey } from './backup/keys.ts'

/** Connexion Google, obligatoire dès que l'application est en ligne. */
export interface GoogleAccess {
  mode: 'google'
  /** Adresse publique, sans chemin ni barre finale. */
  publicUrl: string
  /** Adresses qui ont leur propre espace. Les autres personnes n'entrent que sur invitation. */
  ownerEmails: string[]
  clientId: string
  clientSecret: string
  sessionSecret: string
}

/** « local » : pas de connexion, réservé à l'ordinateur du propriétaire. */
export type Access = { mode: 'local' } | GoogleAccess

export interface BackupConfig {
  folder: string
  publicKey: string
}

export interface Config {
  host: string
  port: number
  dataDir: string
  access: Access
  backup: BackupConfig | undefined
}

type Env = Record<string, string | undefined>

const ACCESS_VARIABLES = ['PUBLIC_URL', 'OWNER_EMAIL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET'] as const
const BACKUP_VARIABLES = ['BACKUP_PUBLIC_KEY', 'BACKUP_DIR'] as const
const SECRET_MIN = 32

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
export const isLoopback = (host: string): boolean => LOOPBACK.has(host.toLowerCase())

const isMissing = (env: Env) => (name: string) => !env[name]?.trim()

function readPublicUrl(text: string): string {
  const url = URL.parse(text)
  const isSafe = url?.protocol === 'https:' || (url?.protocol === 'http:' && isLoopback(url.hostname))
  if (!url || !isSafe || url.pathname !== '/' || url.search || url.hash || url.username) {
    throw new Error('PUBLIC_URL doit être l’adresse du site, en https et sans chemin, par exemple https://genealogie.exemple.fr')
  }
  return url.origin
}

function readAccess(env: Env, host: string): Access {
  const missing = ACCESS_VARIABLES.filter(isMissing(env))
  if (missing.length === ACCESS_VARIABLES.length && env.NODE_ENV !== 'production') {
    if (isLoopback(host)) return { mode: 'local' }
    throw new Error(
      `Sans connexion Google, l’application n’accepte que cet ordinateur : HOST doit rester 127.0.0.1, reçu : « ${host} ».`,
    )
  }
  if (missing.length > 0) {
    throw new Error(`Démarrage refusé : la connexion n’est pas configurée. Il manque ${missing.join(', ')}.`)
  }
  const value = (name: (typeof ACCESS_VARIABLES)[number]) => env[name]!.trim()
  const ownerEmails = [...new Set(value('OWNER_EMAIL').split(',').map((email) => email.trim().toLowerCase()))]
  if (!ownerEmails.every((email) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email))) {
    throw new Error('OWNER_EMAIL doit contenir une adresse e-mail, ou plusieurs séparées par des virgules.')
  }
  const sessionSecret = value('SESSION_SECRET')
  if (sessionSecret.length < SECRET_MIN) throw new Error(`SESSION_SECRET doit compter au moins ${SECRET_MIN} caractères.`)
  return {
    mode: 'google',
    publicUrl: readPublicUrl(value('PUBLIC_URL')),
    ownerEmails,
    clientId: value('GOOGLE_CLIENT_ID'),
    clientSecret: value('GOOGLE_CLIENT_SECRET'),
    sessionSecret,
  }
}

function readBackup(env: Env, access: Access): BackupConfig | undefined {
  const missing = BACKUP_VARIABLES.filter(isMissing(env))
  if (missing.length === BACKUP_VARIABLES.length && access.mode === 'local') return undefined
  if (missing.length > 0) {
    throw new Error(`Démarrage refusé : les sauvegardes ne sont pas configurées. Il manque ${missing.join(', ')}.`)
  }
  const publicKey = env.BACKUP_PUBLIC_KEY!.trim()
  // La valeur n'est pas répétée : ce pourrait être la clé privée, collée par erreur.
  if (!isPublicKey(publicKey)) throw new Error('BACKUP_PUBLIC_KEY doit être la clé publique, celle qui commence par « age1 ».')
  return { folder: resolve(env.BACKUP_DIR!.trim()), publicKey }
}

export function readConfig(env: Env): Config {
  const rawPort = env.PORT || '3000'
  const port = Number(rawPort)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT doit être un nombre entre 1 et 65535, reçu : « ${rawPort} »`)
  }
  // Par défaut, seule la machine locale a accès à l'application.
  const host = env.HOST || '127.0.0.1'
  const access = readAccess(env, host)
  return { host, port, dataDir: resolve(env.DATA_DIR || 'data/app'), access, backup: readBackup(env, access) }
}
