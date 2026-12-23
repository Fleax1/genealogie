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

/** Un panneau ouvert cache le reste de la page aux recherches par rôle : on attend qu'il ait disparu. */
const noPanel = (page: Page) => expect(page.locator('[role=dialog], [role=listbox]')).toHaveCount(0)
/** Ouvre « Affichage », sur un arbre dessiné, le temps d'y changer un réglage. */
export async function inSettings(page: Page, change: () => Promise<unknown>) {
  await page.getByRole('button', { name: 'Affichage', exact: true }).click()
  await expect(page.getByRole('switch', { name: 'Ce qui manque' })).toBeVisible()
  await change()
  await page.keyboard.press('Escape')
  await noPanel(page)
}
/** « Tout voir » et le zoom : à l'écran sur ordinateur, dans « Affichage » sur téléphone. */
export async function showAll(page: Page) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Affichage', exact: true }).click()
  await page.getByRole('button', { name: 'Tout voir' }).click()
  await noPanel(page)
}
export async function zoomIn(page: Page, times = 1) {
  const zoom = async () => {
    for (let turn = 0; turn < times; turn++) await page.getByRole('button', { name: 'Zoomer', exact: true }).click()
  }
  await (isPhone(page) ? inSettings(page, zoom) : zoom())
}
/** Choisit combien de générations sont dessinées. */
export const chooseGenerations = (page: Page, name: string) =>
  inSettings(page, async () => {
    await page.getByLabel('Générations affichées').click()
    await page.getByRole('option', { name }).click()
    await expect(page.locator('[role=listbox]')).toHaveCount(0)
  })

/** Une action rangée derrière un bouton (« … », « Ajouter », « Gérer l’arbre ») : panneau sur téléphone, menu sur ordinateur. */
async function openActions(page: Page, button: string) {
  await page.getByRole('button', { name: button, exact: true }).click()
  const list = page.getByRole(isPhone(page) ? 'dialog' : 'menu')
  await expect(list).toBeVisible()
  return list
}
export const onSheet = async (page: Page, name: string) => (await openActions(page, 'Toutes les actions')).getByText(name, { exact: true }).click()
export const addToSheet = async (page: Page, name: string) => (await openActions(page, 'Ajouter')).getByText(name, { exact: true }).click()
export const onTree = async (page: Page, name: string) => (await openActions(page, 'Gérer l’arbre')).getByText(name, { exact: true }).click()
async function expectAbsent(page: Page, button: string, name: RegExp) {
  const list = await openActions(page, button)
  await expect(list.getByText(name)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
}
export const expectNotOnSheet = (page: Page, name: RegExp) => expectAbsent(page, 'Toutes les actions', name)
/** Sans aucune action permise, le bouton lui-même est absent. */
export async function expectNotOnTree(page: Page, name: RegExp) {
  await expect(page.getByRole('region', { name: 'L’arbre' })).toBeVisible()
  if (await page.getByRole('button', { name: 'Gérer l’arbre' }).count()) await expectAbsent(page, 'Gérer l’arbre', name)
}
