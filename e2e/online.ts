import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
