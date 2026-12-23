import { expect, test, type Page } from '@playwright/test'
import type { TreeSummary } from '../core/trees.ts'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await expect(page.getByText('Import terminé', { exact: true })).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage: test.info().project.name === 'ordinateur' })
}
const dead = ['1 DEAT', '2 DATE 1870']
/** Luc, ses parents et ses grands-parents. */
const first = file(
  ...person('I1', 'Luc /Témoin/', '1832'), '1 SEX M', '1 SOUR @S1@', ...dead, ...person('I2', 'Jean /Témoin/', '12 MAR 1802'), '1 SEX M', '1 OCCU meunier', ...dead,
  ...person('I3', 'Lise /Modèle/', '1805'), '1 SEX F', ...dead, ...person('I4', 'Pierre /Témoin/', '1770'), '1 SEX M', ...dead, ...person('I5', 'Anne /Fictif/', '3 MAY 1775'), '1 SEX F', ...dead,
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 MARR', '2 DATE 1829', '0 @F2@ FAM', '1 HUSB @I4@', '1 WIFE @I5@', '1 CHIL @I2@', '0 @S1@ SOUR', '1 TITL Registre fictif de Testigny',
)
/** Jean et sa mère y sont déjà, avec un frère que le premier arbre ne connaît pas. */
const second = file(
  ...person('I1', 'Marcel /Témoin/', '1810'), '1 SEX M', ...dead, ...person('I2', 'Jean /Témoin/', '12 MAR 1802'), '1 SEX M', '1 OCCU maire', ...dead, ...person('I3', 'Anne /Fictif/', '3 MAY 1775'), '1 SEX F', ...dead,
  '0 @F1@ FAM', '1 WIFE @I3@', '1 CHIL @I2@', '1 CHIL @I1@',
)
/** Les tests partagent la même base : la page ne voit que les deux arbres de celui-ci. */
async function openTrees(page: Page, label: string, content?: string): Promise<string> {
  const [other, own] = [treeName(`${label}, arrivée`), treeName(`${label}, départ`)]
  await page.route(/\/api\/trees$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    return route.fulfill({ response, json: ((await response.json()) as TreeSummary[]).filter(({ name }) => name === other || name === own) })
  })
  await createTree(page, other, 'Rose')
  if (content) {
    await chooseFile(page, content)
    await page.getByRole('button', { name: /Marcel Témoin/ }).click()
  }
  await createTree(page, own)
  await chooseFile(page, first)
  await page.getByRole('button', { name: /Luc Témoin/ }).click()
  await page.getByRole('region', { name: /Individu racine/ }).getByRole('link', { name: 'Luc Témoin' }).click()
  await page.getByRole('link', { name: 'Copier vers un autre arbre…' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Copier Luc Témoin vers un autre arbre' })).toBeVisible()
  return other
}
const preview = (page: Page) => page.getByTestId('preview')

test('une branche rejoint un arbre où deux personnes sont déjà, puis s’annule d’un coup', async ({ page }) => {
  const other = await openTrees(page, 'Copier', second)
  // Seul, Luc se rattache quand même à son père, déjà là-bas.
  await expect(page.getByRole('listitem', { name: 'Jean Témoin' })).toContainText('Hors de la copie')
  await expect(preview(page)).toContainText('1 personne, 1 famille, 1 source')
  await page.getByText('Avec ses ancêtres', { exact: true }).click()
  const jean = page.getByRole('listitem', { name: 'Jean Témoin' })
  await expect(jean).toContainText('Nés le même jour')
  await expect(jean.getByRole('button', { name: 'Même personne' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('listitem', { name: 'Anne Fictif' })).toBeVisible()
  await expect(preview(page)).toContainText('3 personnes, 1 famille, 1 source')
  await expect(preview(page)).toContainText('2 personnes déjà dans')
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  await shot(page, 'apercu')
  // Une réponse change aussitôt ce qui sera copié.
  await jean.getByRole('button', { name: 'Deux personnes' }).click()
  await expect(preview(page)).toContainText('4 personnes, 2 familles')
  await jean.getByRole('button', { name: 'Même personne' }).click()
  await expect(preview(page)).toContainText('3 personnes, 1 famille')
  await preview(page).getByRole('button', { name: 'Voir les personnes' }).click()
  await expect(page.getByRole('dialog', { name: 'Personnes à copier' })).toContainText('Pierre Témoin')
  await page.keyboard.press('Escape')

  await preview(page).getByRole('button', { name: 'Copier 3 personnes' }).click()
  await expect(page.getByText(`3 personnes copiées dans «\u00a0${other}\u00a0»`, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Luc Témoin' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Registre fictif de Testigny')
  await expect(page.getByRole('region', { name: 'Dans d’autres arbres' })).toContainText('Luc Témoin')
  await shot(page, 'copie-faite')
  await page.getByRole('link', { name: 'Jean Témoin' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Jean Témoin' })).toBeVisible()
  for (const name of ['Pierre Témoin', 'Anne Fictif', 'Marcel Témoin']) await expect(page.getByRole('link', { name }).first()).toBeVisible()
  await expect(page.getByRole('main')).toContainText(/maire/i)

  await page.goto(page.url().replace(/personnes\/.*/, 'historique'))
  const change = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Copie depuis un autre arbre' })
  await expect(change).toContainText('3 personnes, 1 famille, 1 source')
  await shot(page, 'historique')
  await change.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('main')).toContainText('Copie retirée')
  await page.goto(page.url().replace('historique', 'personnes'))
  await expect(page.getByRole('main')).toContainText('Marcel Témoin')
  await expect(page.getByRole('main').getByText('Luc Témoin')).toHaveCount(0)
})

test('un arbre encore vide se remplit avec une branche', async ({ page }) => {
  const other = await openTrees(page, 'Vide')
  await page.getByText('Avec ses ancêtres et ses descendants', { exact: true }).click()
  await expect(preview(page)).toContainText('5 personnes, 2 familles, 1 source')
  await preview(page).getByRole('button', { name: 'Copier 5 personnes' }).click()
  await expect(page.getByText(`5 personnes copiées dans «\u00a0${other}\u00a0»`, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Luc Témoin' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Jean Témoin')
})
