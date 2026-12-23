import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true })
}
const place = (name: string) => `2 PLAC ${name}, France`
const lineage = file(
  ...person('I1', 'Jean /Témoin/', '12 MAR 1832'), place('Villefictive'), '1 SEX M', '1 DEAT', '2 DATE 1890',
  // Père : naissance approchée, mais un mariage daté au jour près.
  ...person('I2', 'Pierre /Témoin/', 'ABT 1800'), place('Villefictive'), '1 SEX M',
  // Mère : son père est connu, pas sa mère.
  ...person('I3', 'Anne /Fictif/', '4 MAY 1805'), place('Bourg-Modèle'), '1 SEX F', '1 DEAT', '2 DATE 1870',
  // Aucune date : tout se déduit de sa fille.
  '0 @I4@ INDI', '1 NAME Luc /Fictif/', '1 SEX M',
  // Une sœur n'est pas une ancêtre.
  ...person('I5', 'Rose /Témoin/', '1834'), '1 SEX F',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 CHIL @I5@', '1 MARR', '2 DATE 7 JAN 1830', place('Testigny'),
  '0 @F2@ FAM', '1 HUSB @I4@', '1 CHIL @I3@',
)
const list = (page: Page) => page.getByRole('list', { name: 'Prochains actes à trouver' }).locator(':scope > li')
const expectNoOverflow = async (page: Page) => expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)

async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, lineage)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
}

test('accueil : les ancêtres à remonter, et l’acte à saisir', async ({ page }) => {
  await openTree(page, 'Prochains actes')
  await expect(page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Ancêtres à remonter/ })).toContainText('3')
  const next = page.getByRole('list', { name: 'Le prochain acte à trouver' }).locator(':scope > li')
  await expect(next).toHaveCount(1)
  await expect(next).toContainText(/Sosa 2\s*Pierre Témoin.*Parents inconnus.*Acte de mariage avec Anne Fictif.*7 janvier 1830.*Testigny, France/s)
  await expectNoOverflow(page)
  await shot(page, 'accueil')

  await next.getByRole('link', { name: 'Saisir l’acte' }).click()
  await expect(page.getByRole('combobox', { name: 'Sorte d’acte' })).toContainText('Mariage')
  await expect(page.getByRole('main')).toContainText('Pierre Témoin')
  await expect(page.getByRole('main')).toContainText('Anne Fictif')
  // Rien n'est encore saisi : quitter ne demande rien.
  await page.goBack()
  await expect(next).toHaveCount(1)
})

test('page complète : filtres, période expliquée et ancêtre écarté', async ({ page }) => {
  await openTree(page, 'Liste des actes')
  await page.getByRole('link', { name: 'Voir toute la liste' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prochains actes à trouver')
  await expect(list(page)).toHaveCount(3)
  await expect(list(page).nth(0)).toContainText(/Sosa 2\s*Pierre Témoin.*Parents inconnus.*Acte de mariage avec Anne Fictif.*7 janvier 1830.*Testigny, France/s)
  await expect(list(page).nth(1)).toContainText(/Sosa 3\s*Anne Fictif.*Mère inconnue.*Acte de naissance.*4 mai 1805.*Bourg-Modèle, France/s)
  await expect(list(page).nth(2)).toContainText(/Sosa 6\s*Luc Fictif.*Lieu inconnu\. Commence par Bourg-Modèle, France\s*\(naissance de son enfant Anne Fictif\)/s)
  await expect(list(page).nth(0)).toContainText('Ensuite : acte de naissance, vers 1800')
  await expectNoOverflow(page)
  await shot(page, 'liste')

  await list(page).nth(2).getByRole('button', { name: /pourquoi cette période/ }).click()
  await expect(page.getByRole('group', { name: 'Période probable' })).toContainText('Anne Fictif')
  await page.keyboard.press('Escape')

  await page.getByLabel('Filtrer par nom ou commune').fill('testi')
  await expect(list(page)).toHaveCount(1)
  await list(page).getByRole('link', { name: 'Pierre Témoin' }).click()
  await page.getByRole('button', { name: 'Retour aux prochains actes' }).click()
  await expect(list(page)).toHaveCount(1)
  await page.getByLabel('Filtrer par nom ou commune').fill('')
  await page.getByRole('combobox', { name: 'Branche' }).click()
  await page.getByRole('option', { name: 'Père de la mère' }).click()
  await expect(list(page)).toHaveText([/Anne Fictif/, /Luc Fictif/])

  await list(page).nth(1).getByRole('button', { name: 'Ne plus chercher ses parents' }).click()
  await expect(list(page)).toHaveCount(1)
  const dropped = page.getByRole('region', { name: 'Écartés des recherches' })
  await expect(dropped).toContainText('Luc Fictif')
  await page.reload()
  await expect(dropped).toContainText('Luc Fictif')
  await dropped.getByRole('button', { name: 'Chercher à nouveau' }).click()
  await expect(dropped).toHaveCount(0)
  await expect(list(page)).toHaveCount(2)
})
