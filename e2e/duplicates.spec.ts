import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, createTree, forbidOutsideRequests, onSheet, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await expect(page.getByText('Import terminé', { exact: true })).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` })
}
const twice = file(
  ...person('I1', 'Marc /Témoin/', '4 MAY 1832'), '1 SEX M',
  // Jean : comme fils de Pierre et Anne, puis comme père de Marc.
  ...person('I2', 'Jean /Témoin/', '12 MAR 1802'), '1 SEX M', '2 PLAC Testigny', '1 OCCU meunier', '1 DEAT', '2 DATE 1861',
  ...person('I3', 'Jean /Témoin/', '12 MAR 1802'), '1 SEX M', '1 OCCU maire', '1 DEAT', '2 DATE 3 FEB 1862', '2 PLAC Bourg-Modèle',
  ...person('I4', 'Pierre /Témoin/', '1770'), '1 SEX M', ...person('I5', 'Anne /Fictif/', '1775'), '1 SEX F',
  ...person('I6', 'Lise /Modèle/', '1805'), '1 SEX F',
  // Deux homonymes nés le même jour, dans deux familles.
  ...person('I7', 'Rose /Exemple/', '9 SEP 1850'), '1 SEX F', '1 DEAT', '2 DATE 1900', ...person('I8', 'Rose /Exemple/', '9 SEP 1850'), '1 SEX F', '1 DEAT', '2 DATE 1901',
  '0 @F1@ FAM', '1 HUSB @I4@', '1 WIFE @I5@', '1 CHIL @I2@', '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I6@', '1 CHIL @I1@',
)
const card = (page: Page) => page.getByRole('main').getByRole('article')
const counter = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })
const expectNoScroll = async (page: Page) => {
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  expect(await page.evaluate('document.documentElement.scrollHeight - innerHeight')).toBeLessThanOrEqual(0)
}
async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, twice)
  await page.getByRole('button', { name: /Marc Témoin/ }).click()
  await expect(page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Doublons/ })).toBeVisible()
}

test('un doublon à la fois : comparer, choisir, fusionner, annuler', async ({ page }) => {
  await openTree(page, 'Doublons')
  await page.getByRole('region', { name: 'À faire' }).scrollIntoViewIfNeeded()
  await shot(page, 'accueil')
  await page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Doublons/ }).click()
  await expect(counter(page, '1 sur 2')).toBeVisible()
  await expect(card(page)).toContainText('Nés le même jour')
  await expect(card(page).getByRole('region')).toContainText([/Pierre Témoin, Anne Fictif/, /Lise Modèle.*Marc Témoin/s])
  await expectNoScroll(page)
  await shot(page, 'paire')

  // Rien n'est choisi d'avance là où les fiches se contredisent.
  await page.getByRole('button', { name: 'Comparer et fusionner' }).click()
  const confirm = page.getByRole('button', { name: 'Fusionner les deux fiches' })
  await expect(page.getByRole('region', { name: 'Que garder ?' })).toBeVisible()
  await shot(page, 'comparer')
  await expect(confirm).toBeDisabled()
  await page.getByRole('group', { name: 'Décès' }).getByText(/1862/).click()
  await expect(page.getByRole('region', { name: 'Gardé sans rien choisir' })).toContainText(/meunier.*maire/s)
  await expect(confirm).toBeEnabled()
  await expectNoScroll(page)
  await shot(page, 'choisi')
  await confirm.click()

  // Retour à la liste, sur le suivant.
  await expect(counter(page, '1 sur 1')).toBeVisible()
  await expect(card(page)).toContainText('Rose Exemple')
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(counter(page, 'sur 2')).toBeVisible()
  await expect(page.getByText('Changement annulé', { exact: true })).toBeVisible()
})

test('deux personnes différentes : la paire part, et se retrouve', async ({ page }) => {
  await openTree(page, 'Homonymes')
  await page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Doublons/ }).click()
  await page.getByRole('button', { name: 'Suivant' }).click()
  await expect(card(page)).toContainText('Rose Exemple')
  await page.getByRole('button', { name: 'Deux personnes', exact: true }).click()
  await expect(counter(page, '1 sur 1')).toBeVisible()
  await expect(card(page)).toContainText('Jean Témoin')
  await page.reload()
  await page.getByRole('button', { name: 'Personnes différentes (1)' }).click()
  await expect(card(page)).toContainText('Rose Exemple')
  await page.keyboard.press('d')
  await expect(page.getByText('Aucune paire écartée')).toBeVisible()
  await page.getByRole('button', { name: 'Retour aux doublons' }).click()
  await expect(counter(page, 'sur 2')).toBeVisible()
})

test('depuis une fiche, puis dans l’historique', async ({ page }) => {
  await openTree(page, 'Depuis une fiche')
  await page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Doublons/ }).click()
  await card(page).getByRole('link', { name: 'Jean Témoin' }).first().click()
  await expect(page.getByRole('button', { name: 'Retour aux doublons' })).toBeVisible()
  const own = page.getByRole('region', { name: 'Doublon possible' })
  await expect(own.getByRole('link')).toHaveText(/Comparer avec Jean Témoin/)
  await own.scrollIntoViewIfNeeded()
  await shot(page, 'fiche')

  // Une fiche choisie à la main : un père et son fils ne se réunissent pas.
  const pick = async (name: string) => {
    await onSheet(page, 'Fusionner avec une autre fiche')
    const dialog = page.getByRole('dialog', { name: 'Fusionner avec une autre fiche' })
    await dialog.getByLabel('Chercher une personne').fill(name)
    await dialog.getByRole('button', { name: new RegExp(name) }).first().click()
  }
  await pick('Pierre')
  await expect(page.getByText('Impossible : Jean Témoin serait son propre ancêtre.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fusionner les deux fiches' })).toHaveCount(0)
  await shot(page, 'refus')
  await page.getByRole('button', { name: 'Retour sans fusionner' }).click()
  await pick('Jean')
  await page.getByRole('group', { name: 'Décès' }).getByText('Garder les deux').click()
  await page.getByRole('button', { name: 'Fusionner les deux fiches' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jean Témoin' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Famille' })).toContainText(/Pierre Témoin.*Lise Modèle/s)

  await onSheet(page, 'Historique')
  await expect(page.getByRole('main').getByRole('listitem').first()).toContainText('Jean Témoin, fiche fusionnée avec Jean Témoin')
  await shot(page, 'historique')
  await page.getByRole('main').getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('main').getByText(/annulation/)).toBeVisible()
})
