import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import Database from 'better-sqlite3'
import type { Logger } from 'drizzle-orm'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { dataPaths } from '../files.ts'
import * as schema from './schema.ts'

export type AppDatabase = BetterSQLite3Database<typeof schema> & { $client: Database.Database }

const MIGRATIONS = join(import.meta.dirname, 'migrations')
/** Copies locales gardées, toutes raisons confondues. */
export const KEPT_BACKUPS = 10

export interface ConnectOptions {
  /** Attente si un autre fil écrit. Elle bloque le fil appelant : courte pour le serveur, longue pour l'import. */
  busyTimeout?: number
  logger?: Logger
}

/** Ouvre la base sans toucher à sa structure. */
export function connect(dataDir: string, { busyTimeout = 50, logger }: ConnectOptions = {}): AppDatabase {
  const client = new Database(dataPaths(dataDir).database, { timeout: busyTimeout })
  client.pragma('journal_mode = WAL')
  client.pragma('synchronous = FULL')
  client.pragma('foreign_keys = ON')
  return drizzle(client, { schema, ...(logger && { logger }) })
}

/** Copie la base dans le dossier des copies locales et retire les plus anciennes. */
export function backupDatabase(db: AppDatabase, dataDir: string, reason: 'migration' | 'reimport' | 'retour'): string {
  const { backups } = dataPaths(dataDir)
  mkdirSync(backups, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const path = join(backups, `${stamp}-avant-${reason}.sqlite`)
  // Un nom provisoire : une copie interrompue ne doit pas passer pour une bonne copie.
  const partial = `${path}.partiel`
  db.$client.prepare('VACUUM INTO ?').run(partial)
  renameSync(partial, path)

  // La liste est relue après la copie : elle contient donc la nouvelle.
  const files = readdirSync(backups)
  for (const name of files.filter((file) => file.endsWith('.partiel'))) rmSync(join(backups, name))
  const copies = files.filter((file) => file.endsWith('.sqlite')).sort()
  for (const name of copies.slice(0, Math.max(0, copies.length - KEPT_BACKUPS))) rmSync(join(backups, name))
  return path
}

function hasPendingMigration(client: Database.Database, folder: string): { isNew: boolean; isPending: boolean } {
  const table = client.prepare(`SELECT 1 FROM sqlite_master WHERE name = '__drizzle_migrations'`).get()
  if (!table) return { isNew: true, isPending: true }
  const last = client.prepare('SELECT max(created_at) AS at FROM __drizzle_migrations').get() as { at: number | null }
  const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf8')) as { entries: { when: number }[] }
  return { isNew: false, isPending: journal.entries.some(({ when }) => when > (last.at ?? 0)) }
}

/** Ouvre la base au démarrage et la met à jour, après une copie locale. */
export function openDatabase(dataDir: string, options: ConnectOptions & { migrations?: string } = {}): AppDatabase {
  const { migrations = MIGRATIONS, ...connectOptions } = options
  mkdirSync(dataDir, { recursive: true })
  const db = connect(dataDir, connectOptions)
  const client = db.$client
  const { isNew, isPending } = hasPendingMigration(client, migrations)
  if (!isPending) return db
  if (!isNew) backupDatabase(db, dataDir, 'migration')
  // SQLite recrée une table pour la modifier : les clés étrangères effaceraient les lignes liées.
  client.pragma('foreign_keys = OFF')
  try {
    migrate(db, { migrationsFolder: migrations })
    if ((client.pragma('foreign_key_check') as unknown[]).length > 0) {
      throw new Error('La mise à jour de la base a cassé des liens. La copie locale d’avant est dans le dossier backups.')
    }
  } catch (error) {
    client.close()
    throw error
  }
  client.pragma('foreign_keys = ON')
  return db
}

export const isBusy = (error: unknown) => {
  const { code, cause } = error as { code?: string; cause?: { code?: string } }
  return (code ?? cause?.code ?? '').startsWith('SQLITE_BUSY')
}

/** Refait une écriture quand un import occupe la base, sans bloquer les autres requêtes pendant l'attente. */
export async function whenFree<T>(write: () => T, patience = 60_000): Promise<T> {
  const deadline = Date.now() + patience
  for (;;) {
    try {
      return write()
    } catch (error) {
      if (!isBusy(error) || Date.now() > deadline) throw error
      await wait(100)
    }
  }
}
