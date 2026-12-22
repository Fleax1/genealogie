import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserContext } from '@playwright/test'
import Database from 'better-sqlite3'

const PORT = 3101
export const ONLINE_URL = `http://127.0.0.1:${PORT}`

const folder = join(tmpdir(), `genealogie-e2e-en-ligne-${process.env.E2E_RUN}`)

/** Session ouverte par e2e/login.ts, réutilisée par tous les tests. */
export const STATE_FILE = join(tmpdir(), `genealogie-e2e-session-${process.env.E2E_RUN}.json`)

/** Réglages d'une application en ligne, avec des identifiants fictifs. Google n'est jamais appelé. */
export const ONLINE_ENV: Record<string, string> = {
  NODE_ENV: 'production',
  HOST: '127.0.0.1',
  PORT: String(PORT),
  DATA_DIR: join(folder, 'data'),
  PUBLIC_URL: ONLINE_URL,
  OWNER_EMAIL: 'proprietaire@example.com',
  GOOGLE_CLIENT_ID: 'client-fictif',
  GOOGLE_CLIENT_SECRET: 'secret-fictif',
  SESSION_SECRET: 'secret-de-test-assez-long-pour-passer',
  // Clé publique fictive : la clé privée n'existe nulle part.
  BACKUP_PUBLIC_KEY: 'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p',
  BACKUP_DIR: join(folder, 'sauvegardes'),
}

/**
 * Ouvre une session d'invité dans un navigateur, comme après un passage par Google, que les tests n'appellent jamais.
 * L'invitation doit exister : c'est elle qui crée l'utilisateur.
 */
export async function signInGuest(context: BrowserContext, email: string) {
  const db = new Database(join(ONLINE_ENV.DATA_DIR!, 'genealogie.sqlite'))
  const now = Date.now()
  const token = randomBytes(24).toString('hex')
  try {
    const { id } = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string }
    db.prepare('INSERT INTO accounts (id, account_id, provider_id, user_id, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), `google-${id}`, 'google', id, email, now, now)
    db.prepare('INSERT INTO sessions (id, token, user_id, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), token, id, now + 3_600_000, now, now)
  } finally {
    db.close()
  }
  const signature = createHmac('sha256', ONLINE_ENV.SESSION_SECRET!).update(token).digest('base64')
  await context.addCookies([{ name: 'genealogie.session_token', value: encodeURIComponent(`${token}.${signature}`), url: ONLINE_URL }])
}
