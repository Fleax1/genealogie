import { expect, test, type Page } from '@playwright/test'
import type { TreeSummary } from '../core/trees.ts'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, counter as total, createTree, forbidOutsideRequests, openScreen, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await expect(page.getByText('Import terminé', { exact: true })).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` })
}
/** Jean et sa femme sont dans les deux arbres. Dans le second, il a un autre prénom en plus et un autre enfant. */
const first = file(
  ...person('I1', 'Marc /Témoin/', '1832'), '1 SEX M', ...person('I2', 'Jean /Témoin/', '12 MAR 1802'), '1 SEX M', '1 OCCU meunier', '1 DEAT', '2 DATE 1861',
  ...person('I3', 'Lise /Modèle/', '1805'), '1 SEX F', ...person('I4', 'Rose /Exemple/', '9 SEP 1850'), '1 SEX F', '1 DEAT', '2 DATE 1900',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@',
)
const second = file(
  ...person('I1', 'Jean Baptiste /Témoin/', '12 MAR 1802'), '1 SEX M', ...person('I2', 'Lise /Modèle/', '1805'), '1 SEX F', ...person('I3', 'Luc /Témoin/', '1840'), '1 SEX M',
  ...person('I4', 'Rose /Exemple/', '9 SEP 1850'), '1 SEX F', '1 DEAT', '2 DATE 1900', ...person('I5', 'Marcel /Fictif/', '1700'), '1 SEX M',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@',
)
const card = (page: Page) => page.getByRole('main').getByRole('article')
const counter = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
const elsewhere = (page: Page) => page.getByRole('region', { name: 'Dans d’autres arbres' })
const expectNoScroll = async (page: Page) => {
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  expect(await page.evaluate('document.documentElement.scrollHeight - innerHeight')).toBeLessThanOrEqual(0)
}
/** Les tests partagent la même base : la page ne voit que les deux arbres de celui-ci. Rend le nom du second. */
async function openTrees(page: Page, label: string): Promise<string> {
  const [other, own] = [treeName(`${label}, second`), treeName(`${label}, premier`)]
  await page.route(/\/api\/trees$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    return route.fulfill({ response, json: ((await response.json()) as TreeSummary[]).filter(({ name }) => name === other || name === own) })
  })
  await createTree(page, other, 'Rose')
  await chooseFile(page, second)
  await expect(total(page, 'Individus')).toHaveText('5')
  await createTree(page, own)
  await chooseFile(page, first)
  await page.getByRole('button', { name: /Marc Témoin/ }).click()
  await expect(page.getByRole('region', { name: 'Tes autres arbres' })).toContainText('Relie les personnes')
  return other
}

test('une personne à la fois : relier, retrouver le lien des deux côtés, délier', async ({ page }) => {
  const other = await openTrees(page, 'Relier')
  await page.getByRole('region', { name: 'Tes autres arbres' }).scrollIntoViewIfNeeded()
  await shot(page, 'accueil')
  await openScreen(page, 'Autres arbres')
  await expect(counter(page, '1 sur 3')).toBeVisible()
  // L'ancêtre le plus proche vient d'abord.
  await expect(card(page)).toContainText('Jean Baptiste Témoin')
  await expect(card(page).getByRole('list')).toContainText('Nés le même jour')
  await expect(card(page)).toContainText(other)
  await expectNoScroll(page)
  await shot(page, 'comparer')
  await page.getByRole('button', { name: 'Même personne' }).click()
  await expect(page.getByText('Fiches reliées', { exact: true })).toBeVisible()
  await expect(card(page)).toContainText('Lise Modèle')
  // Le lien déjà confirmé sert pour la suite.
  await expect(card(page).getByRole('list')).toContainText('Même conjoint')
  await expect(counter(page, '1 sur 2')).toBeVisible()

  await page.getByRole('button', { name: 'Fiches reliées (1)' }).click()
  await card(page).getByRole('link', { name: 'Jean Témoin' }).click()
  await expect(page.getByRole('button', { name: 'Retour à la comparaison' })).toBeVisible()
  await expect(elsewhere(page)).toContainText('Jean Baptiste Témoin')
  await elsewhere(page).scrollIntoViewIfNeeded()
  await shot(page, 'fiche')
  await elsewhere(page).getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jean Baptiste Témoin' })).toBeVisible()
  await expect(elsewhere(page).getByRole('link')).toContainText('Jean Témoin')
  await page.getByRole('button', { name: /^Retour à l’arbre/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jean Témoin' })).toBeVisible()

  await elsewhere(page).getByRole('button', { name: `Délier de « ${other} »` }).click()
  await expect(elsewhere(page)).toHaveCount(0)
  await page.getByRole('listitem').filter({ hasText: 'Fiches déliées' }).getByRole('button', { name: 'Annuler' }).click()
  await expect(elsewhere(page)).toBeVisible()
})

test('deux personnes différentes : la paire part, et se retrouve', async ({ page }) => {
  await openTrees(page, 'Refus')
  await page.getByRole('link', { name: 'Comparer mes arbres' }).click()
  await expect(counter(page, 'sur 3')).toBeVisible()
  while (!(await card(page).textContent())?.includes('Rose Exemple')) await page.getByRole('button', { name: 'Suivant' }).click()
  await page.getByRole('button', { name: 'Deux personnes', exact: true }).click()
  await expect(counter(page, 'sur 2')).toBeVisible()
  await page.reload()
  await expect(counter(page, 'sur 2')).toBeVisible()
  await page.getByRole('button', { name: 'Personnes différentes (1)' }).click()
  await expect(card(page)).toContainText('Rose Exemple')
  await page.keyboard.press('d')
  await expect(page.getByText('Aucune paire écartée')).toBeVisible()
  await page.getByRole('button', { name: 'Retour aux personnes à relier' }).click()
  await expect(counter(page, 'sur 3')).toBeVisible()
})

test('une fiche choisie à la main, que rien ne proposait', async ({ page }) => {
  await openTrees(page, 'À la main')
  await page.getByRole('region', { name: /Individu racine/ }).getByRole('link', { name: 'Marc Témoin' }).click()
  const pick = async (name: string) => {
    await page.getByRole('button', { name: 'Relier à un autre arbre…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Relier à un autre arbre' })
    await expect(dialog.getByLabel('Chercher une personne')).toHaveValue('Marc Témoin')
    await dialog.getByLabel('Chercher une personne').fill(name)
    await dialog.getByRole('button', { name: new RegExp(name) }).click()
  }
  await pick('Marcel')
  await expect(card(page)).toContainText(/Marc Témoin.*Marcel Fictif/s)
  await shot(page, 'a-la-main')
  await page.keyboard.press('m')
  await expect(card(page)).toContainText('Jean Baptiste Témoin')
  await page.goBack()
  await expect(elsewhere(page)).toContainText('Marcel Fictif')
  // Déjà reliée : elle s'ouvre dans les fiches reliées, et une autre fiche du même arbre est refusée.
  await pick('Marcel')
  await expect(page.getByRole('button', { name: 'Délier' })).toBeVisible()
  await page.goBack()
  await pick('Luc')
  await page.getByRole('button', { name: 'Même personne' }).click()
  await expect(page.getByRole('listitem').filter({ hasText: /déjà reliée à une autre fiche/ })).toBeVisible()
  await expect(card(page)).toContainText('Luc Témoin')
})
