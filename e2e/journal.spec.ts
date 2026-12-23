import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'
import { chooseFile, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return
  // Les messages de passage cachent la page : ils s'en vont d'eux-mêmes.
  await page.waitForTimeout(6000)
  await page.evaluate('scrollTo(0, 0)')
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage })
}
const place = (name: string) => `2 PLAC ${name}, France`
const lineage = file(
  ...person('I1', 'Jean /Témoin/', '12 MAR 1832'), place('Villefictive'), '1 SEX M', '1 DEAT', '2 DATE 1890',
  ...person('I2', 'Pierre /Témoin/', 'ABT 1800'), place('Villefictive'), '1 SEX M',
  ...person('I3', 'Anne /Fictif/', '4 MAY 1805'), place('Bourg-Modèle'), '1 SEX F', '1 DEAT', '2 DATE 1870',
  ...person('I5', 'Rose /Témoin/', '1834'), place('Testigny'), '1 SEX F',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 CHIL @I5@', '1 MARR', '2 DATE 7 JAN 1830', place('Testigny'),
)
const nextActs = (page: Page) => page.getByRole('list', { name: 'Prochains actes à trouver' }).locator(':scope > li')
const missing = (page: Page) => page.getByRole('region', { name: 'Actes manquants' }).getByRole('list').first().locator(':scope > li')
const readings = (page: Page) => page.getByRole('list', { name: 'Journal de recherche' }).locator(':scope > li')
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Recherche en archives' }).getByRole('link', { name })
const editor = (page: Page) => page.getByRole('dialog')
const expectNoOverflow = async (page: Page) => expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)

async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, lineage)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
}

test('noter un registre lu pour rien : l’appli n’y renvoie plus', async ({ page }) => {
  await openTree(page, 'Registre lu')
  await expect(nextActs(page).nth(0)).toContainText('Acte de mariage avec Anne Fictif')
  await nextActs(page).nth(0).getByRole('button', { name: 'Noter un registre lu' }).click()

  // La commune, l'année et les deux époux viennent de l'acte cherché.
  await expect(editor(page).getByRole('checkbox', { name: 'Mariages' })).toBeChecked()
  await expect(editor(page).getByRole('combobox', { name: 'Commune' })).toHaveValue('Testigny, France')
  await expect(editor(page).getByRole('textbox', { name: 'Années lues : de' })).toHaveValue('1830')
  await expect(editor(page).getByRole('list', { name: 'Personnes cherchées' })).toHaveText(/Pierre Témoin.*Anne Fictif/s)
  await editor(page).getByLabel('Vues lues').fill('1 à 45')
  await editor(page).getByLabel('Cote').fill('3 E 12')
  await shot(page, 'noter', false)
  await editor(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText('Registre noté dans le journal', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Prochains actes à trouver' })).not.toContainText('Acte de mariage')

  await page.getByRole('link', { name: 'Journal', exact: true }).click()
  await expect(readings(page)).toHaveCount(1)
  await expect(readings(page)).toContainText(/Rien trouvé.*Testigny, France.*3 E 12, vues 1 à 45.*Pierre Témoin.*Anne Fictif/s)
  await expectNoOverflow(page)
  await page.reload()
  await expect(readings(page)).toHaveCount(1)

  // Supprimée, la lecture ne ferme plus rien. Annuler la remet.
  await readings(page).getByRole('button', { name: 'Supprimer cette lecture' }).click()
  await expect(page.getByRole('heading', { name: 'Ton journal est vide' })).toBeVisible()
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(readings(page)).toHaveCount(1)
  await tab(page, 'Prochains actes').click()
  await expect(nextActs(page).nth(0)).not.toContainText('Acte de mariage avec')
  await expect(nextActs(page).nth(0)).toContainText('Pierre Témoin')
})

test('registre à finir : saisie contrôlée, reste à lire, recherche', async ({ page }) => {
  await openTree(page, 'Journal')
  await page.getByRole('link', { name: 'Journal', exact: true }).click()
  await page.getByRole('button', { name: 'Noter un registre' }).click()
  await editor(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(editor(page)).toContainText('Choisis ce que contient ce registre.')
  await editor(page).getByRole('checkbox', { name: 'Naissances' }).check()
  await editor(page).getByRole('combobox', { name: 'Commune' }).fill('Villefictive, France')
  await editor(page).getByRole('textbox', { name: 'Années lues : de' }).fill('1798')
  await editor(page).getByRole('textbox', { name: 'Années lues : à' }).fill('1800')
  await editor(page).getByRole('combobox', { name: 'Ajouter : Personnes cherchées' }).fill('pierre')
  await page.getByRole('option', { name: /Pierre Témoin/ }).click()
  await editor(page).getByLabel('Dépôt').fill('Archives fictives')
  await editor(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(readings(page)).toHaveCount(1)

  await page.getByRole('button', { name: 'Noter un registre' }).click()
  await editor(page).getByRole('checkbox', { name: 'Décès' }).check()
  await editor(page).getByRole('combobox', { name: 'Commune' }).fill('Bourg-Modèle, France')
  await editor(page).getByRole('radio', { name: 'À finir' }).check()
  await editor(page).getByLabel('Note').fill('Reprendre à la lettre F.')
  await editor(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(readings(page)).toHaveCount(2)
  await expectNoOverflow(page)
  await shot(page, 'journal')

  await page.getByRole('button', { name: /^À finir/ }).click()
  await expect(readings(page)).toHaveCount(1)
  await readings(page).getByRole('button', { name: 'Reprendre' }).click()
  await editor(page).getByRole('radio', { name: 'Absent ou illisible' }).check()
  await editor(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText('Lecture modifiée', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^Tous/ }).click()
  await page.getByLabel('Chercher dans le journal').fill('temoin pierre')
  await expect(readings(page)).toHaveCount(1)
  await expect(readings(page)).toContainText('Archives fictives')

  await tab(page, 'Actes manquants').click()
  await page.getByLabel('Filtrer par nom ou commune').fill('pierre temoin')
  const birth = missing(page).filter({ hasText: 'Acte de naissance' })
  await expect(birth).toContainText(/Rien trouvé le .* : naissances, baptêmes, 1798 à 1800\./)
  await expect(birth).toContainText('Reste à lire :')
  await shot(page, 'reste-a-lire')
})

test('actes manquants : tout l’arbre, filtres et classements', async ({ page }) => {
  await openTree(page, 'Actes manquants')
  await page.getByRole('link', { name: 'Actes manquants' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Actes manquants')
  // Rose n'est pas une ancêtre : elle est là quand même.
  await expect(missing(page).filter({ hasText: 'Rose Témoin' })).not.toHaveCount(0)
  await expectNoOverflow(page)

  await page.getByRole('combobox', { name: 'Classement' }).click()
  await page.getByRole('option', { name: 'Par commune' }).click()
  await expect(page.getByRole('region', { name: 'Testigny' })).toContainText('Acte de mariage')
  // Sans lieu connu, l'acte est rangé dans la commune à essayer d'abord.
  await expect(page.getByRole('region', { name: 'Testigny' })).toContainText('Lieu inconnu. Commence par Testigny')
  await expect(page.getByRole('region', { name: 'Bourg-Modèle' })).toBeVisible()
  await expectNoOverflow(page)
  await shot(page, 'actes-manquants')

  await page.getByRole('combobox', { name: 'Sorte d’acte' }).click()
  await page.getByRole('option', { name: 'Mariages' }).click()
  await page.getByRole('textbox', { name: 'Années : de' }).fill('1830')
  await page.getByRole('textbox', { name: 'Années : à' }).fill('1830')
  await expect(page.getByRole('status').filter({ hasText: '1 acte' })).toBeVisible()
  await page.getByRole('region', { name: 'Testigny' }).getByRole('link', { name: 'Pierre Témoin' }).click()
  await page.getByRole('button', { name: 'Retour aux actes manquants' }).click()
  await expect(page.getByRole('textbox', { name: 'Années : de' })).toHaveValue('1830')
  await page.getByRole('button', { name: 'Effacer les filtres' }).click()
  await expect(page.getByRole('region', { name: 'Bourg-Modèle' })).toBeVisible()
})

test('statistique : actes trouvés par mois', async ({ page }) => {
  await openTree(page, 'Actes par mois')
  await nextActs(page).nth(0).getByRole('link', { name: 'Saisir l’acte' }).click()
  await expect(page.getByRole('main')).toContainText('Anne Fictif')
  const statistics = page.url().replace(/(arbres\/\d+).*/, '$1/statistiques')
  await page.getByLabel('Date de l’événement').fill('7/01/1830')
  await page.getByRole('button', { name: 'Enregistrer l’acte' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Mariage de Pierre Témoin')
  await page.goto(statistics)
  await page.getByRole('group', { name: 'Thème' }).getByRole('button', { name: 'Recherche' }).click()
  await expect(page.getByRole('region', { name: 'Actes trouvés par mois' })).toContainText('1 en 12 mois')
  await shot(page, 'actes-par-mois')
})

test('50 000 individus : les actes manquants restent fluides', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  await createTree(page, treeName('Grand arbre manquants'))
  await chooseFile(page, generateTree({ individuals: 50_000 }).gedcom)
  await expect(page.getByText('Rapport d’import')).toBeVisible({ timeout: 90_000 })
  // L'arbre est chargé avant la mesure : son chargement a son propre objectif.
  const screens = page.getByRole('navigation', { name: 'Écrans de l’arbre' })
  await screens.getByRole('link', { name: 'Personnes' }).click()
  await expect(page.getByText(/^50.000 personnes$/)).toBeVisible()
  await screens.getByRole('link', { name: 'Accueil' }).click()
  const start = Date.now()
  await page.getByRole('link', { name: 'Actes manquants' }).click()
  await expect(missing(page)).toHaveCount(60, { timeout: 60_000 })
  const opened = Date.now() - start
  const typing = Date.now()
  await page.getByLabel('Filtrer par nom ou commune').fill('zzzz')
  await expect(page.getByText('Aucun acte ne correspond à ces filtres.')).toBeVisible()
  const filtered = Date.now() - typing
  console.log(`actes manquants, 50 000 individus : ouverture ${opened} ms, filtre ${filtered} ms`)
  const margin = process.env.CI ? 4 : 1
  expect(opened).toBeLessThan(3000 * margin)
  expect(filtered).toBeLessThan(1000 * margin)
})
