import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

// BASE_URL vise une application déjà lancée, par exemple dans un conteneur.
const externalUrl = process.env.BASE_URL
const port = 3100

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  // Les imports passent l'un après l'autre : un test peut attendre celui du grand arbre.
  timeout: 60_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: externalUrl ?? `http://127.0.0.1:${port}`,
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
        webServer: {
          command: 'npm start',
          url: `http://127.0.0.1:${port}/api/health`,
          env: { HOST: '127.0.0.1', PORT: String(port), DATA_DIR: join(tmpdir(), `genealogie-e2e-${Date.now()}`) },
          reuseExistingServer: false,
        },
      }),
})
