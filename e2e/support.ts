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

/** Écrans rangés dans « Menu » sur téléphone. Sur ordinateur, ce sont des onglets, sauf ceux d'« Enquêter ». */
const isPhone = (page: Page) => page.viewportSize()!.width < 768
const DESKTOP_TABS = ['Descendance', 'Carte', 'Statistiques']
export const screens = (page: Page) => page.getByRole('navigation', { name: 'Écrans de l’arbre' })
/** Le lien d'un écran, une fois ouvert le menu qui le contient. */
export async function screenLink(page: Page, name: string) {
  const own = new RegExp(`^${name}`)
  if (!isPhone(page) && DESKTOP_TABS.includes(name)) return screens(page).getByRole('link', { name: own })
  await screens(page).getByRole('button', { name: isPhone(page) ? /^Menu/ : /^Enquêter/ }).click()
  return isPhone(page) ? page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: own }) : page.getByRole('menuitem', { name: own })
}
export async function openScreen(page: Page, name: string) {
  await (await screenLink(page, name)).click()
  await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0)
}
