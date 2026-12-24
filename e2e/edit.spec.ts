import { expect, test, type Page } from '@playwright/test'
import { file, witnesses } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, onSheet, onTree, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const eventItem = (page: Page, name: string | RegExp) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4, name }) }).filter({ has: page.getByRole('button', { name: /^Modifier : / }) })
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png` })
}

async function openJean(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, file(...witnesses, '0 @S1@ SOUR', '1 TITL Registre fictif'))
  await expect(counter(page, 'Individus')).toHaveText('4')
  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Personnes' }).click()
  await page.getByRole('main').getByRole('link', { name: /Jean Témoin/ }).click()
  await expect(title(page)).toHaveText('Jean Témoin')
}
const dialog = (page: Page) => page.getByRole('dialog')
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Enregistrer' }).click()

test('corriger une naissance, puis l’annuler depuis l’historique', async ({ page }) => {
  await openJean(page, 'Corriger')
  await page.evaluate('window.sameDocument = true')
  await eventItem(page, 'Naissance').getByRole('button', { name: 'Modifier : Naissance' }).click()
  const date = dialog(page).getByLabel('Date')
  await expect(date).toHaveValue('12 mars 1802')
  await date.fill('à la Saint-Jean')
  await expect(dialog(page).getByText(/Date non comprise/)).toBeVisible()
  await date.fill('14 brumaire an 9')
  await expect(dialog(page).getByText('Compris : 14 brumaire an IX (5 novembre 1800)')).toBeVisible()
  await dialog(page).getByLabel('Lieu').fill('Testigny')
  await dialog(page).getByRole('button', { name: 'Ajouter une note' }).click()
  await dialog(page).getByLabel('Note', { exact: true }).fill('Relu sur le registre')
  await expectNoOverflow(page)
  await shot(page, 'evenement')
  await save(page)

  await expect(dialog(page)).toBeHidden()
  await expect(eventItem(page, 'Naissance')).toContainText('14 brumaire an IX')
  await expect(eventItem(page, 'Naissance')).toContainText('Relu sur le registre')
  await expect(eventItem(page, 'Naissance')).toContainText('Marraine : Rose Modèle')
  await expect(page.getByText('° 1800').first()).toBeVisible()
  await shot(page, 'fiche')

  await onSheet(page, 'Historique')
  await expect(title(page)).toHaveText('Historique de Jean Témoin')
  await expect(page.getByText('14 brumaire an IX (5 novembre 1800), Testigny')).toBeVisible()
  await expectNoOverflow(page)
  await shot(page, 'historique')
  await page.getByRole('button', { name: 'Annuler', exact: true }).last().click()
  await expect(page.getByRole('button', { name: 'Rétablir' })).toBeVisible()
  await expect(page.getByText('Annulé', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Retour à la fiche' }).click()
  await expect(eventItem(page, 'Naissance')).toContainText('12 mars 1802')
  await expect(page.getByText('Relu sur le registre')).toBeHidden()
  expect(await page.evaluate('window.sameDocument')).toBe(true)
})

test('« Modifier le nom » touché avant l’arrivée des détails ouvre quand même le formulaire', async ({ page }) => {
  await openJean(page, 'Trop tôt')
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/api\/trees\/\d+\/people\/\d+$/, async (route) => {
    await held
    await route.continue()
  })
  await page.reload()
  await onSheet(page, 'Modifier le nom')
  await expect(dialog(page)).toHaveCount(0)
  release()
  await expect(dialog(page).getByLabel('Prénoms')).toHaveValue('Jean')
})

test('ajouter un métier et un mariage, changer le nom, supprimer', async ({ page }) => {
  await openJean(page, 'Ajouter')
  await page.getByRole('button', { name: 'Ajouter un événement' }).click()
  await dialog(page).getByRole('combobox').click()
  await page.getByRole('option', { name: 'Profession' }).click()
  await dialog(page).getByLabel('Métier').fill('meunier')
  await dialog(page).getByLabel('Date').fill('vers 1830')
  await save(page)
  await expect(eventItem(page, /Profession/)).toContainText('Vers 1830')
  // Le message propose d'annuler aussitôt.
  await page.getByRole('button', { name: 'Annuler', exact: true }).first().click()
  await expect(eventItem(page, /Profession/)).toHaveCount(0)

  await onSheet(page, 'Modifier le nom')
  await dialog(page).getByLabel('Prénoms').fill('Gaspard')
  await dialog(page).getByLabel('Surnom ou prénom d’usage').fill('Petit-Jean')
  await shot(page, 'nom')
  await save(page)
  await expect(title(page)).toHaveText('Gaspard Témoin')
  await expect(page.getByText('dit « Petit-Jean »')).toBeVisible()

  await page.getByRole('button', { name: 'Ajouter une note' }).click()
  await dialog(page).getByLabel('Note', { exact: true }).fill('Première ligne\nSeconde ligne')
  await save(page)
  await expect(page.getByText('Première ligne')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Modifier les notes' })).toBeVisible()

  await page.getByRole('region', { name: 'Famille' }).getByRole('link', { name: /Anne/ }).click()
  await expect(title(page)).toHaveText('Anne Fictif')
  await page.getByRole('button', { name: 'Ajouter un événement' }).click()
  await dialog(page).getByRole('combobox').click()
  await page.getByRole('option', { name: 'Divorce' }).click()
  await dialog(page).getByLabel('Date').fill('1810')
  await save(page)
  await expect(eventItem(page, 'Divorce')).toContainText('Avec Pierre Témoin')

  await eventItem(page, 'Mariage').getByRole('button', { name: 'Modifier : Mariage' }).click()
  await dialog(page).getByRole('button', { name: 'Supprimer' }).click()
  await expect(dialog(page).getByText('Supprimer cet événement ?')).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Supprimer' }).click()
  await expect(eventItem(page, 'Mariage')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Famille' }).getByRole('link', { name: /Gaspard Témoin/ })).toBeVisible()
})

test('une fiche changée ailleurs n’est pas écrasée', async ({ page, context }) => {
  await openJean(page, 'Conflit')
  const other = await context.newPage()
  await other.goto(page.url())
  for (const one of [page, other]) await onSheet(one, 'Modifier le nom')
  await dialog(other).getByLabel('Prénoms').fill('Gaspard')
  await save(other)
  await expect(title(other)).toHaveText('Gaspard Témoin')

  await dialog(page).getByLabel('Prénoms').fill('Jeannot')
  // Une saisie commencée ne se perd pas en cliquant à côté.
  await page.mouse.click(5, 5)
  await expect(dialog(page)).toBeVisible()
  await save(page)
  await expect(dialog(page).getByText(/a changé entre-temps/)).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Annuler' }).click()
  await expect(title(page)).toHaveText('Gaspard Témoin')
})

test('un réimport garde les modifications, sans pouvoir annuler celles d’avant', async ({ page }) => {
  await openJean(page, 'Réimport')
  await onSheet(page, 'Modifier le nom')
  await dialog(page).getByLabel('Prénoms').fill('Gaspard')
  await save(page)
  await expect(title(page)).toHaveText('Gaspard Témoin')

  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Accueil' }).click()
  await onTree(page, 'Mettre à jour avec un fichier')
  await chooseFile(page, file(...witnesses, '0 @S1@ SOUR', '1 TITL Registre fictif'))
  await expect(page.getByText('1 fiche modifiée dans l’appli')).toBeVisible()
  await expectNoOverflow(page)
  await page.getByRole('button', { name: 'Mettre l’arbre à jour' }).click()
  await expect(counter(page, 'Individus')).toHaveText('4')
  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Personnes' }).click()
  await expect(page.getByRole('main').getByRole('link', { name: /Gaspard Témoin/ })).toBeVisible()
  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Accueil' }).click()

  // L'historique reste lisible, sans retour arrière possible.
  await onTree(page, 'Historique')
  await expect(page.getByRole('insertion').getByText('Gaspard')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Annuler', exact: true })).toHaveCount(0)
})

test('les « / » d’une date se mettent tout seuls, sans gêner une correction', async ({ page }) => {
  await openJean(page, 'Barres')
  await eventItem(page, 'Naissance').getByRole('button', { name: 'Modifier : Naissance' }).click()
  const date = dialog(page).getByLabel('Date')
  await date.fill('')
  await date.pressSequentially('1780')
  await expect(date).toHaveValue('1780')
  await date.fill('')
  await date.pressSequentially('12031845')
  await expect(date).toHaveValue('12/03/1845')
  await expect(dialog(page).getByText('Compris : 12 mars 1845')).toBeVisible()
  await shot(page, 'barres')

  // Corriger le mois au milieu : le curseur reste où il est.
  for (let step = 0; step < 5; step++) await date.press('ArrowLeft')
  await date.press('Backspace')
  await date.pressSequentially('4')
  await expect(date).toHaveValue('12/04/1845')
  for (let step = 0; step < 5; step++) await date.press('Delete')
  await date.pressSequentially('1846')
  await expect(date).toHaveValue('12/04/1846')
  await save(page)
  await expect(eventItem(page, 'Naissance')).toContainText('12 avril 1846')
})

test('la précision d’une date se choisit dans une liste', async ({ page }) => {
  await openJean(page, 'Précision')
  await eventItem(page, 'Naissance').getByRole('button', { name: 'Modifier : Naissance' }).click()
  const date = dialog(page).getByLabel('Date', { exact: true })
  const precision = dialog(page).getByLabel('Précision')
  const choose = async (name: string) => {
    await precision.click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await expect(precision).toHaveText('Exacte')
  await date.fill('1903')
  await precision.click()
  await expect(page.getByRole('option')).toHaveCount(8)
  await shot(page, 'precision-liste')
  await page.getByRole('option', { name: 'Vers', exact: true }).click()
  await expect(date).toHaveValue('1903')
  await expect(dialog(page).getByText('Compris : vers 1903')).toBeVisible()
  await shot(page, 'precision-vers')

  await choose('Entre')
  await expect(dialog(page).getByText('Il manque une des deux dates.')).toBeVisible()
  await dialog(page).getByLabel('Date : fin').fill('1905')
  await expect(dialog(page).getByText('Compris : entre 1903 et 1905')).toBeVisible()
  await expectNoOverflow(page)
  await shot(page, 'precision-entre')

  // Le mot écrit au clavier passe dans la liste, sans couper la frappe.
  await choose('Exacte')
  await date.fill('')
  await date.pressSequentially('avant 12031845')
  await expect(date).toHaveValue('12/03/1845')
  await expect(precision).toHaveText('Avant')
  await choose('Vers')
  await save(page)
  await expect(eventItem(page, 'Naissance')).toContainText('Vers le 12 mars 1845')

  // La fiche rouverte retrouve le choix, et l'effacement de la date ne laisse rien.
  await eventItem(page, 'Naissance').getByRole('button', { name: 'Modifier : Naissance' }).click()
  await expect(precision).toHaveText('Vers')
  await expect(date).toHaveValue('12 mars 1845')
  await date.fill('')
  await save(page)
  await expect(eventItem(page, 'Naissance')).not.toContainText('1845')
})
