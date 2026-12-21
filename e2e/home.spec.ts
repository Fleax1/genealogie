import { expect, test } from '@playwright/test'

test('la page d’accueil s’affiche et confirme que le serveur répond', async ({ page, baseURL }) => {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  const origin = new URL(baseURL ?? '').origin
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && url.origin !== origin) {
      problems.push(`Requête vers un service extérieur : ${url.origin}`)
    }
  })

  await page.goto('/')

  await expect(page).toHaveTitle('Généalogie')
  await expect(page.getByRole('banner')).toContainText('Généalogie')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tes arbres, réunis au même endroit')
  await expect(page.getByRole('status')).toContainText('Le serveur répond et le dossier de données est accessible.')
  const overflow = await page.evaluate('document.documentElement.scrollWidth - innerWidth')
  expect(overflow).toBeLessThanOrEqual(0)
  expect(problems).toEqual([])
})

test('la page signale un dossier de données inaccessible', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({ status: 503, json: { status: 'error', storage: 'error' } }),
  )
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('ne peut pas écrire')
})

test('la page signale un serveur injoignable', async ({ page }) => {
  await page.route('**/api/health', (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('Le serveur ne répond pas.')
})
