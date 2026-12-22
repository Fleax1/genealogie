import { expect, test, type Page } from '@playwright/test'
import { file, witnesses } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const dialog = (page: Page) => page.getByRole('dialog')
const family = (page: Page) => page.getByRole('region', { name: 'Famille' })
const card = (page: Page, name: string | RegExp) => page.locator('.tree-card[role=button]').and(page.getByRole('button', { name }))
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
}
const goTo = (page: Page, screen: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: screen }).click()

async function importFamily(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, file(...witnesses))
  await expect(counter(page, 'Individus')).toHaveText('4')
}
async function openSheet(page: Page, name: RegExp) {
  await goTo(page, 'Personnes')
  await page.getByRole('main').getByRole('link', { name }).click()
  await expect(title(page)).toHaveText(name)
}
const addRelative = async (page: Page, kind: string) => {
  await page.getByRole('button', { name: 'Ajouter un proche' }).click()
  await page.getByRole('menuitem', { name: kind, exact: true }).click()
}

test('toucher « Père inconnu » ajoute ce père, et le message permet d’annuler', async ({ page }) => {
  await importFamily(page, 'Père inconnu')
  await openSheet(page, /Pierre Témoin/)
  await page.getByRole('link', { name: 'Voir sa famille en arbre' }).click()
  const unknown = card(page, 'Ajouter le père de Pierre Témoin')
  await expect(unknown).toBeVisible()
  await shot(page, 'pere-inconnu')
  await unknown.click()
  await expect(dialog(page).getByRole('heading', { name: 'Ajouter le père de Pierre Témoin' })).toBeVisible()
  await expect(dialog(page).getByLabel('Nom de famille')).toHaveValue('Témoin')
  await dialog(page).getByLabel('Prénoms').fill('Paul')
  await dialog(page).getByLabel('Date de naissance').fill('vers 1740')
  await expect(dialog(page).getByText('Compris : vers 1740')).toBeVisible()
  await dialog(page).getByLabel('Lieu de naissance').fill('Testigny')
  await dialog(page).getByRole('switch').click()
  await dialog(page).getByLabel('Date de décès').fill('avant 1800')
  await expectNoOverflow(page)
  await shot(page, 'saisie')
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click()

  await expect(dialog(page)).toBeHidden()
  await expect(card(page, /^Paul Témoin.*Père/)).toBeVisible()
  await expect(unknown).toHaveCount(0)
  await expect(card(page, 'Ajouter la mère de Pierre Témoin')).toBeVisible()
  await card(page, /^Paul Témoin.*Père/).click()
  await expect(page.getByRole('complementary', { name: 'Personne choisie' }).getByRole('button', { name: 'Ajouter un proche' })).toBeVisible()
  await shot(page, 'pere-ajoute')
  await page.getByRole('button', { name: 'Annuler', exact: true }).first().click()
  await expect(unknown).toBeVisible()

  // Au clavier aussi.
  await unknown.focus()
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toBeVisible()
})

test('ajouter une épouse, un enfant et un frère depuis la fiche', async ({ page }) => {
  await importFamily(page, 'Proches')
  await openSheet(page, /Jean Témoin/)
  await addRelative(page, 'Conjoint')
  await dialog(page).getByLabel('Prénoms').fill('Zoé')
  await dialog(page).getByLabel('Nom de famille').fill('Second')
  await dialog(page).getByLabel('Date du mariage').fill('3 mai 1825')
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click()
  await expect(family(page).getByRole('link', { name: /Conjoint Zoé Second/ })).toBeVisible()
  await expect(family(page).getByText('mariage 1825')).toBeVisible()

  // La seule union est proposée d'office, et le nom du père passe à l'enfant.
  await addRelative(page, 'Enfant')
  await expect(dialog(page).getByText('Avec Zoé Second')).toBeVisible()
  await expect(dialog(page).getByLabel('Nom de famille')).toHaveValue('Témoin')
  await dialog(page).getByLabel('Nom de famille').fill('')
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click()
  await expect(dialog(page).getByText('Donne au moins un prénom ou un nom de famille.')).toBeVisible()
  await dialog(page).getByLabel('Prénoms').fill('Luc')
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click()
  await expect(family(page).getByRole('link', { name: /Enfant Luc/ })).toBeVisible()

  await addRelative(page, 'Frère ou sœur')
  await dialog(page).getByLabel('Prénoms').fill('Rémi')
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click()
  await expect(family(page).getByRole('link', { name: /Frère ou sœur Rémi Témoin/ })).toBeVisible()
  await expectNoOverflow(page)
  await shot(page, 'fiche')
})

test('relier quelqu’un déjà dans l’arbre, changer la filiation, détacher', async ({ page }) => {
  await importFamily(page, 'Relier')
  await openSheet(page, /Jean Témoin/)
  await addRelative(page, 'Frère ou sœur')
  await dialog(page).getByText('Déjà dans l’arbre').click()
  await dialog(page).getByLabel('Chercher une personne').fill('rose')
  await dialog(page).getByRole('button', { name: /Rose Modèle/ }).click()
  await shot(page, 'relier')
  await dialog(page).getByRole('button', { name: 'Relier' }).click()
  await expect(dialog(page)).toBeHidden()
  await family(page).getByRole('link', { name: /Rose Modèle/ }).click()
  await expect(title(page)).toHaveText('Rose Modèle')

  await page.getByRole('button', { name: 'Modifier les liens' }).click()
  await dialog(page).getByRole('combobox', { name: 'Nature de la filiation' }).click()
  await page.getByRole('option', { name: 'Adoption' }).click()
  await expect(page.getByText('Filiation modifiée', { exact: true })).toBeVisible()
  await expect(page.locator('h4', { hasText: 'Parents, par adoption' })).toBeAttached()
  await expectNoOverflow(page)
  await shot(page, 'liens')
  await dialog(page).getByRole('button', { name: 'Détacher de ces parents' }).click()
  await expect(dialog(page).getByText(/Détacher Rose Modèle de Pierre Témoin et Anne Fictif/)).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Confirmer' }).click()
  await expect(dialog(page).getByText('Aucun lien de famille.')).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Fermer' }).last().click()
  await expect(family(page).getByText('Aucun proche connu')).toBeVisible()
})

test('un lien impossible est refusé dans la fenêtre', async ({ page }) => {
  await importFamily(page, 'Boucle')
  await openSheet(page, /Pierre Témoin/)
  await addRelative(page, 'Père')
  await dialog(page).getByText('Déjà dans l’arbre').click()
  await dialog(page).getByLabel('Chercher une personne').fill('jean')
  await dialog(page).getByRole('button', { name: /Jean Témoin/ }).click()
  await dialog(page).getByRole('button', { name: 'Relier' }).click()
  await expect(dialog(page).getByText(/serait son propre ancêtre/)).toBeVisible()
})

test('supprimer une fiche, la retrouver dans l’historique et l’annuler', async ({ page }) => {
  await importFamily(page, 'Supprimer')
  await openSheet(page, /Jean Témoin/)
  await page.getByRole('button', { name: 'Supprimer la fiche' }).click()
  await shot(page, 'supprimer')
  await dialog(page).getByRole('button', { name: 'Supprimer la fiche' }).click()
  await expect(title(page)).toHaveText('Personnes')
  await expect(page.getByRole('main').getByRole('link', { name: /Jean Témoin/ })).toHaveCount(0)

  await goTo(page, 'Accueil')
  await page.getByRole('link', { name: 'Historique' }).click()
  await expect(page.getByRole('main').getByText(/Jean Témoin, fiche supprimée/)).toBeVisible()
  await expectNoOverflow(page)
  await shot(page, 'historique')
  await page.getByRole('main').getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Rétablir' })).toBeVisible()
  await openSheet(page, /Jean Témoin/)
  await expect(family(page).getByRole('link', { name: /Anne Fictif/ })).toBeVisible()
})

test('commencer un arbre sans fichier', async ({ page }) => {
  const name = treeName('Sans fichier')
  await createTree(page, name)
  await shot(page, 'commencer')
  await page.getByRole('button', { name: 'Commencer sans fichier' }).click()
  await dialog(page).getByLabel('Prénoms').fill('Emma')
  await dialog(page).getByLabel('Nom de famille').fill('Témoin')
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click()
  await expect(card(page, /^Emma Témoin/)).toBeVisible()
  await expect(page.getByText('Import terminé')).toHaveCount(0)

  await card(page, 'Ajouter la mère d’Emma Témoin').click()
  await dialog(page).getByLabel('Prénoms').fill('Lise')
  await dialog(page).getByRole('button', { name: 'Ajouter', exact: true }).click()
  await expect(card(page, /^Lise.*Mère/)).toBeVisible()

  await goTo(page, 'Accueil')
  await expect(counter(page, 'Individus')).toHaveText('2')
  await expect(page.getByRole('heading', { name: 'Commencé dans l’appli' })).toBeVisible()
  // La racine ne se supprime pas tant qu'il reste quelqu'un.
  await openSheet(page, /Emma Témoin/)
  await page.getByRole('button', { name: 'Supprimer la fiche' }).click()
  await expect(dialog(page).getByText(/Choisis d’abord une autre racine/)).toBeVisible()
})
