import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await expect(page.getByText('Import terminé', { exact: true })).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png` })
}
const wrong = file(
  ...person('I1', 'Jean /Témoin/', '12 MAR 1832'), '1 SEX M', '1 DEAT', '2 DATE 1890',
  // Mort avant son mariage et la naissance de sa fille.
  ...person('I2', 'Pierre /Témoin/', '4 MAY 1800'), '1 SEX M', '1 DEAT', '2 DATE 3 FEB 1825',
  // Mère à 53 ans de Rose.
  ...person('I3', 'Anne /Fictif/', '4 MAY 1803'), '1 SEX F', '1 DEAT', '2 DATE 1870',
  ...person('I4', 'Rose /Témoin/', '6 JUN 1856'), '1 SEX F',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 CHIL @I4@', '1 MARR', '2 DATE 7 JAN 1830',
)
const card = (page: Page) => page.getByRole('main').getByRole('article')
const facts = (page: Page) => page.getByRole('list', { name: 'Ce qui se contredit' }).getByRole('listitem')
const expectNoScroll = async (page: Page) => {
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  expect(await page.evaluate('document.documentElement.scrollHeight - innerHeight')).toBeLessThanOrEqual(0)
}

async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, wrong)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Incohérences/ })).toContainText('1 point impossible et 1 cas rare')
}

test('un point à la fois : corriger une date, juger normal, annuler', async ({ page }) => {
  await openTree(page, 'Incohérences')
  await page.getByRole('region', { name: 'À faire' }).scrollIntoViewIfNeeded()
  await shot(page, 'accueil')
  await page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Incohérences/ }).click()
  await expect(page.getByRole('status').filter({ hasText: '1 sur 2' })).toBeVisible()
  await expect(card(page)).toContainText('Fait daté après le décès')
  await expect(card(page)).toContainText('Impossible')
  await expect(facts(page)).toHaveText([/3 février 1825.*Son décès/s, /7 janvier 1830.*Son mariage avec Anne Fictif.*4 ans après son décès/s, /12 mars 1832.*Naissance de son fils Jean Témoin.*7 ans après son décès/s, /6 juin 1856.*Rose Témoin/s])
  await expectNoScroll(page)
  await shot(page, 'impossible')

  // Le suivant, puis retour depuis une fiche au même endroit.
  await page.getByRole('button', { name: 'Suivant' }).click()
  await expect(card(page)).toContainText('Parent très âgé')
  await expect(facts(page).nth(1)).toContainText('à 53 ans')
  await shot(page, 'rare')
  await facts(page).nth(1).getByRole('link', { name: 'Rose Témoin' }).click()
  await page.getByRole('button', { name: 'Retour aux incohérences' }).click()
  await expect(card(page)).toContainText('Parent très âgé')

  // Jugé normal : il part, et se retrouve à part.
  await page.getByRole('button', { name: 'C’est normal' }).click()
  await expect(page.getByRole('status').filter({ hasText: '1 sur 1' })).toBeVisible()
  await expect(card(page)).toContainText('Fait daté après le décès')
  await page.reload()
  await page.getByRole('button', { name: 'Jugés normaux (1)' }).click()
  await expect(card(page)).toContainText('Parent très âgé')
  await page.getByRole('button', { name: 'Signaler de nouveau' }).click()
  await expect(page.getByText('Rien n’est jugé normal')).toBeVisible()
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(card(page)).toContainText('Parent très âgé')
  await page.getByRole('button', { name: 'Retour aux points à vérifier' }).click()

  await expect(card(page)).toContainText('Fait daté après le décès')

  // Corrigée sur place, la date règle le point.
  await facts(page).nth(0).getByRole('button', { name: /^Corriger/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Décès' })
  await dialog.getByRole('button', { name: 'Supprimer' }).click()
  await dialog.getByRole('button', { name: 'Supprimer' }).click()
  await expect(page.getByText('Aucune incohérence')).toBeVisible()
  await expectNoScroll(page)
})

test('depuis une fiche, et avec d’autres seuils', async ({ page }) => {
  await openTree(page, 'Seuils')
  await page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Incohérences/ }).click()
  await page.getByRole('button', { name: 'Suivant' }).click()
  await facts(page).nth(1).getByRole('link', { name: 'Rose Témoin' }).click()
  const own = page.getByRole('region', { name: 'À vérifier' })
  await expect(own.getByRole('link')).toHaveText([/Fait daté après le décès, Pierre Témoin/, /Parent très âgé, Anne Fictif/])
  await own.scrollIntoViewIfNeeded()
  await shot(page, 'fiche')
  await own.getByRole('link', { name: /Parent très âgé/ }).click()
  await expect(card(page)).toContainText('âge maximal d’une mère, 50 ans')
  await card(page).getByRole('button', { name: 'Changer' }).click()
  const dialog = page.getByRole('dialog', { name: 'Seuils' })
  await shot(page, 'seuils')
  await dialog.getByLabel('Âge maximal d’une mère').fill('55')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '1 sur 1' })).toBeVisible()
  await expect(card(page)).toContainText('Fait daté après le décès')
  // Au clavier.
  await page.keyboard.press('n')
  await expect(page.getByText('Aucune incohérence')).toBeVisible()
})
