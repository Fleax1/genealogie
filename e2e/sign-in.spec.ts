import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type Page } from '@playwright/test'
import { ONLINE_ENV, ONLINE_URL } from './online.ts'

// Une seconde instance, réglée comme en ligne. BASE_URL vise une application déjà lancée : sans objet ici.
test.skip(Boolean(process.env.BASE_URL), 'Demande l’instance en mode connexion lancée par Playwright')
test.use({ baseURL: ONLINE_URL })

const root = join(import.meta.dirname, '..')
async function emergencyLink(): Promise<string> {
  const { stdout } = await promisify(execFile)(process.execPath, ['server/auth/emergency-link.ts'], {
    cwd: root,
    env: { ...process.env, ...ONLINE_ENV },
  })
  return /https?:\S+/.exec(stdout)![0]
}
async function signIn(page: Page) {
  await page.goto(await emergencyLink())
  await page.getByRole('button', { name: 'Ouvrir mon compte' }).click()
  await expect(page.getByRole('button', { name: /^(Créer un arbre|Nouvel arbre)$/ })).toBeVisible()
}
const signInButton = (page: Page) => page.getByRole('button', { name: 'Se connecter avec Google' })

// Un nouveau lien annule le précédent : ces essais se suivent, et sur une seule taille d'écran.
test.describe.configure({ mode: 'serial' })
const onlyOnce = () => test.skip(test.info().project.name !== 'ordinateur', 'Les deux tailles d’écran se gêneraient')

test('sans connexion, seule la page de connexion s’affiche', async ({ page }) => {
  await page.goto('/arbres/1/personnes')
  await expect(signInButton(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rechercher' })).toHaveCount(0)
  const overflow = await page.evaluate('document.documentElement.scrollWidth - innerWidth')
  expect(overflow).toBeLessThanOrEqual(0)
})

test('le bouton mène chez Google, avec la bonne adresse de retour', async ({ page }) => {
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: 'Page de Google' }))
  await page.goto('/')
  await signInButton(page).click()
  await page.waitForURL('https://accounts.google.com/**')
  expect(new URL(page.url()).searchParams.get('redirect_uri')).toBe(`${ONLINE_URL}/api/auth/callback/google`)
})

test('un compte refusé reçoit une explication', async ({ page }) => {
  await page.goto('/?error=signup_disabled')
  await expect(page.getByText('Ce compte Google n’a pas accès à cette application.')).toBeVisible()
})

test('le lien de secours ouvre le compte une seule fois, et l’appareil peut être déconnecté à distance', async ({ page, browser }) => {
  onlyOnce()
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await signIn(page)
  await expect(page).toHaveURL(`${ONLINE_URL}/`)
  expect(problems).toEqual([])

  const other = await (await browser.newContext({ baseURL: ONLINE_URL })).newPage()
  const link = await emergencyLink()
  await other.goto(link)
  await other.getByRole('button', { name: 'Ouvrir mon compte' }).click()
  await expect(other.getByRole('link', { name: 'Mon compte' })).toBeVisible()
  await other.goto('about:blank')
  await other.goto(link)
  await other.getByRole('button', { name: 'Ouvrir mon compte' }).click()
  await expect(other.getByText('Ce lien a déjà servi ou a expiré.')).toBeVisible()
  await other.goto('/')
  await expect(other.getByRole('link', { name: 'Mon compte' })).toBeVisible()

  await page.getByRole('link', { name: 'Mon compte' }).click()
  await expect(page.getByText('proprietaire@example.com')).toBeVisible()
  await expect(page.getByText('Cet appareil')).toHaveCount(1)
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 360, height: 740 })
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  await page.setViewportSize(size)
  const disconnect = page.getByRole('button', { name: /^Déconnecter (Chrome|Appareil)/ })
  while ((await disconnect.count()) > 0) {
    const before = await disconnect.count()
    await disconnect.first().click()
    await expect(disconnect).toHaveCount(before - 1)
  }
  // L'autre appareil perd l'accès à sa prochaine demande.
  await other.goto('/')
  await expect(signInButton(other)).toBeVisible()
  await other.context().close()

  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(signInButton(page)).toBeVisible()
})

test('une session fermée pendant l’utilisation ramène à la connexion', async ({ page }) => {
  onlyOnce()
  await signIn(page)
  await page.context().clearCookies()
  await page.getByRole('link', { name: 'Mon compte' }).click()
  await expect(signInButton(page)).toBeVisible()
})
