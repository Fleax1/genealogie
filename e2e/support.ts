import { expect, test, type Page } from '@playwright/test'

export const gedcomFile = (content: string | Uint8Array, name = 'arbre-fictif.ged') => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(content),
})
export const chooseFile = (page: Page, content: string | Uint8Array, name?: string) =>
  page.locator('input[type=file]').setInputFiles(gedcomFile(content, name))

/** Noms propres à chaque essai : les tests partagent la même base. */
export const treeName = (label: string) => `${label} ${test.info().project.name} ${test.info().testId.slice(-6)}`

export async function createTree(page: Page, name: string, color = 'Bleu') {
  await page.goto('/')
  await page.getByRole('button', { name: /^(Créer un arbre|Nouvel arbre)$/ }).click()
  await page.getByLabel('Nom').fill(name)
  await page.getByTitle(color).click()
  await page.getByRole('button', { name: 'Créer l’arbre' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Importer un fichier')
}
export const counter = (page: Page, label: string) =>
  page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd')

/** Icônes comprises, la page n'appelle jamais un service extérieur. */
export function forbidOutsideRequests(page: Page, baseURL: string | undefined) {
  const origin = new URL(baseURL ?? '').origin
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http')) expect(url.origin).toBe(origin)
  })
}
