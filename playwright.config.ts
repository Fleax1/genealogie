import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// Commun à la configuration et aux tests, que Playwright lance dans d'autres processus.
process.env.E2E_RUN ??= String(Date.now())
const { ONLINE_ENV, ONLINE_URL, STATE_FILE } = await import('./e2e/online.ts')

// BASE_URL vise une application déjà lancée, par exemple dans un conteneur.
const externalUrl = process.env.BASE_URL
const port = 3100

export default defineConfig({
  testDir: 'e2e',
  // LOGIN_LINK : lien de secours d'une application en ligne, visée par BASE_URL.
  ...(process.env.LOGIN_LINK ? { globalSetup: './e2e/login.ts' } : {}),
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  // Les imports passent l'un après l'autre : un test peut attendre celui du grand arbre.
  timeout: 60_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: externalUrl ?? `http://127.0.0.1:${port}`,
    ...(process.env.LOGIN_LINK ? { storageState: STATE_FILE } : {}),
    // Il cacherait des requêtes aux réponses simulées. e2e/install.spec.ts le remet.
    serviceWorkers: 'block',
    // CHROMIUM_PATH : navigateur déjà installé, quand celui de Playwright est absent.
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  projects: [
    { name: 'ordinateur', use: { ...devices['Desktop Chrome'] } },
    { name: 'téléphone', use: { ...devices['Pixel 7'] } },
  ],
  ...(externalUrl
    ? {}
    : {
        webServer: [
          {
            command: 'npm start',
            url: `http://127.0.0.1:${port}/api/health`,
            env: { HOST: '127.0.0.1', PORT: String(port), DATA_DIR: join(tmpdir(), `genealogie-e2e-${process.env.E2E_RUN}`) },
            reuseExistingServer: false,
          },
          // La même application, réglée comme en ligne. Elle sert la page construite par la première.
          { command: 'node server/main.ts', url: `${ONLINE_URL}/api/health`, env: ONLINE_ENV, reuseExistingServer: false },
        ],
      }),
})
