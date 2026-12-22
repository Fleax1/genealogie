import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import Database from 'better-sqlite3'

export class AlreadyRunning extends Error {}

/**
 * Réserve le dossier de données à une seule instance. Le verrou est tenu par
 * le système : il disparaît avec le processus, même après un arrêt brutal.
 */
export async function lockDataFolder(dataDir: string, patience = 15_000): Promise<() => void> {
  mkdirSync(dataDir, { recursive: true })
  const deadline = Date.now() + patience
  for (;;) {
    const client = new Database(join(dataDir, 'instance.lock'), { timeout: 0 })
    try {
      client.exec('BEGIN EXCLUSIVE')
      return () => client.close()
    } catch (error) {
      client.close()
      if (!(error as { code?: string }).code?.startsWith('SQLITE_BUSY')) throw error
      if (Date.now() >= deadline) throw new AlreadyRunning('Une autre instance de l’application utilise déjà ces données. Démarrage refusé.')
    }
    // Pendant une mise à jour, l'ancienne instance a le temps de s'arrêter.
    await wait(200)
  }
}
