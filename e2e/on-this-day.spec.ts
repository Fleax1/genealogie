import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const family = file(
  // Même jour que son père, mais la racine n'est pas une ancêtre.
  ...person('I1', 'Jean /Témoin/', '23 DEC 1832'), '1 SEX M',
  ...person('I2', 'Pierre /Témoin/', '23 DEC 1802'), '1 SEX M', '1 DEAT', '2 DATE 24 DEC 1870',
  ...person('I3', 'Anne /Fictif/', '4 MAY 1805'), '1 SEX F', '1 DEAT', '2 DATE 23 DEC 1880',
  ...person('I4', 'Luc /Témoin/', 'FRENCH_R 3 NIVO 2'), '1 SEX M',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 MARR', '2 DATE 23 DEC 1830',
  '0 @F2@ FAM', '1 HUSB @I4@', '1 CHIL @I2@',
)
const section = (page: Page) => page.getByRole('region', { name: 'Ce jour-là' })
const rows = (page: Page) => section(page).getByRole('listitem')

test('accueil : les ancêtres du jour, et rien les autres jours', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 23, 12))
  await createTree(page, treeName('Ce jour-là'))
  await chooseFile(page, family)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()

  await expect(section(page)).toContainText('23 décembre')
  await expect(rows(page)).toHaveText([
    /Pierre Témoin\s*Naissance en 1802, il y a 224 ans/, /Pierre Témoin et Anne Fictif\s*Mariage en 1830, il y a 196 ans/, /Anne Fictif\s*Décès en 1880, il y a 146 ans/,
  ])
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/accueil-${test.info().project.name}.png`, fullPage: true })
  await section(page).getByRole('button', { name: 'Voir l’autre événement' }).click()
  await expect(rows(page)).toHaveCount(4)
  await expect(rows(page).last()).toContainText('Naissance en 1793')

  // L'appli laissée ouverte change de jour en revenant à l'écran.
  await page.clock.setFixedTime(new Date(2026, 11, 24, 8))
  await page.evaluate('document.dispatchEvent(new Event("visibilitychange"))')
  await expect(rows(page)).toHaveText([/Pierre Témoin\s*Décès en 1870, il y a 156 ans/])
  await rows(page).getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Pierre')

  await page.clock.setFixedTime(new Date(2026, 11, 25, 12))
  await page.goBack()
  await expect(page.getByText('Individu racine (Sosa 1)')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Individu racine' }).getByRole('link')).toBeVisible()
  await expect(section(page)).toHaveCount(0)
})
