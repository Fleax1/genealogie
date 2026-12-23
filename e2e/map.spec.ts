import { expect, test, type Page } from '@playwright/test'
import { travellers } from '../tests/support/travellers.ts'
import { chooseFile, createTree, forbidOutsideRequests, openScreen, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name })
const summary = (page: Page) => page.getByTestId('map-summary')
const panel = (page: Page, name: string) => page.getByRole('complementary', { name })
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
/** La carte est vraiment dessinée : WebGL et le calcul à part ont démarré, sans adresse extérieure. */
const expectDrawn = (page: Page) => expect(page.locator('.atlas')).toHaveAttribute('data-ready', 'true')
const expectNoScroll = async (page: Page) =>
  expect(await page.evaluate('[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]')).toEqual([0, 0])

async function openMap(page: Page, label: string, root?: RegExp) {
  await createTree(page, treeName(label))
  await chooseFile(page, travellers)
  await button(page, /Jean Témoin/).waitFor()
  if (root) {
    await button(page, root).click()
    await expect(page.getByText('Individu racine (Sosa 1)')).toBeVisible()
  }
  await openScreen(page, 'Carte')
  await expectDrawn(page)
}

test('voir les événements par lieu, les filtrer, et revenir d’une fiche au même endroit', async ({ page }) => {
  await openMap(page, 'Carte')
  await expect(summary(page)).toHaveText('23 événements dans 19 lieux.')
  await expectNoScroll(page)

  await button(page, /^Naissances, /).click()
  await expect(summary(page)).toHaveText('7 événements dans 5 lieux.')
  await button(page, /^Naissances, /).click()

  // La période se règle aussi au clavier.
  const first = page.getByRole('group', { name: 'Période affichée' }).getByRole('slider').first()
  await first.focus()
  await page.keyboard.press('PageUp')
  // Deux naissances sont plus anciennes. Une autre et un décès n'ont pas de date utilisable.
  await expect(summary(page)).toHaveText('19 événements dans 16 lieux, 2 autres sans date précise.')
  await button(page, 'Toute la période').click()

  await button(page, /^Lieux/).click()
  const places = page.getByRole('dialog', { name: 'Lieux de l’arbre' })
  await expect(places.getByRole('region', { name: 'Non placés' })).toContainText('Lieu-dit Introuvablix')
  await expect(places.getByRole('region', { name: 'Approximatifs' })).toContainText('Origine vague')
  await expect(places.getByRole('region', { name: 'Approximatifs' })).toContainText('Seul le pays est connu')
  await places.getByRole('button', { name: 'Rouen, Seine-Maritime, France', exact: true }).click()

  await expect(panel(page, 'Lieu choisi')).toContainText('Rouen, Seine-Maritime')
  await expect(panel(page, 'Lieu choisi').getByRole('listitem')).toHaveCount(4)
  await expectNoScroll(page)
  await panel(page, 'Lieu choisi').getByRole('link', { name: 'Anne Fictif' }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Anne Fictif')
  await button(page, 'Retour à la carte').click()
  await expect(panel(page, 'Lieu choisi')).toContainText('Rouen, Seine-Maritime')
})

test('lire les déplacements par génération et par branche', async ({ page }) => {
  await openMap(page, 'Déplacements')
  await button(page, 'Déplacements').click()
  await expect(page.getByText('Choisis d’abord l’individu racine')).toBeVisible()

  await openMap(page, 'Déplacements racine', /Jean Témoin/)
  await button(page, 'Déplacements').click()
  await expect(summary(page)).toContainText('Toutes les générations : 15 déplacements connus, distance médiane')
  await button(page, 'Lire les déplacements').click()
  await expect(summary(page)).toContainText('Génération 5')
  await expect(summary(page)).toContainText('Génération 3')
  await button(page, 'Mettre en pause').click()
  await button(page, 'Génération plus ancienne').click()
  await expect(summary(page)).toContainText(/Génération [45]/)
  await button(page, 'Voir la liste').click()
  await expect(panel(page, 'Lieu choisi').getByRole('heading')).toContainText(/Génération [45]/)
  await button(page, 'Fermer').click()

  await page.getByRole('slider', { name: 'Avancement' }).focus()
  await page.keyboard.press('End')
  await page.getByRole('list', { name: 'Branches' }).getByRole('button', { name: 'Père du père' }).click()
  await expect(summary(page)).toContainText('10 déplacements connus')
  await page.getByRole('list', { name: 'Branches' }).getByRole('button', { name: 'Père du père' }).click()
  await button(page, 'Ancêtres directs').click()
  await page.getByLabel('Côté').click()
  await page.getByRole('option', { name: 'Côté maternel' }).click()
  await expect(summary(page)).toContainText('7 déplacements connus')
  await expectNoScroll(page)
})

test('placer un lieu à la main, le retrouver, puis rendre la position automatique', async ({ page }) => {
  await openMap(page, 'Placer')
  const start = async () => {
    await button(page, /^Lieux/).click()
    await button(page, 'Placer Lieu-dit Introuvablix').click()
  }
  await start()
  const placer = panel(page, 'Placer un lieu')
  await expect(placer.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
  // Toucher la carte suffit.
  const box = (await page.locator('.atlas').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.3)
  await expect(placer.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
  await placer.getByLabel('Chercher une commune').fill('grenob')
  await placer.getByRole('button', { name: 'Grenoble, Isère' }).click()
  await placer.getByRole('switch', { name: 'Position approximative' }).click()
  await placer.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(summary(page)).toHaveText('24 événements dans 20 lieux.')

  await page.reload()
  await expect(summary(page)).toHaveText('24 événements dans 20 lieux.')
  await button(page, /^Lieux/).click()
  await expect(page.getByRole('dialog', { name: 'Lieux de l’arbre' }).getByRole('region', { name: 'Approximatifs' })).toContainText('Position approximative, choisie à la main.')
  await button(page, 'Placer Lieu-dit Introuvablix').click()
  await expect(placer.getByRole('switch', { name: 'Position approximative' })).toBeChecked()
  await placer.getByRole('button', { name: 'Position automatique' }).click()
  await expect(summary(page)).toHaveText('23 événements dans 19 lieux.')
})

test('suivre le parcours d’une personne, et mesurer les distances dans les statistiques', async ({ page }) => {
  await openMap(page, 'Parcours')
  await tab(page, 'Personnes').click()
  await page.getByRole('link', { name: /Jean Témoin/ }).click()
  await page.getByRole('link', { name: 'Voir sur la carte' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Parcours de Jean Témoin')
  await expectDrawn(page)
  await expect(panel(page, 'Parcours').getByRole('listitem')).toHaveText([/^1.*Naissance.*Rouen/, /^2.*marin.*Le Havre/, /^3.*Recensement.*Paris/, /^4.*Décès.*Nantes/])
  await expect(panel(page, 'Parcours')).toContainText('km à vol d’oiseau')
  await expectNoScroll(page)
  await button(page, 'Carte de l’arbre').click()
  await expect(summary(page)).toBeVisible()

  await openScreen(page, 'Statistiques')
  // La carte a aussi un bouton « Lieux » : attendre l'autre écran avant de cliquer.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Statistiques')
  await button(page, 'Lieux').click()
  const card = page.getByRole('region', { name: 'Distance entre les conjoints' })
  await expect(card).toContainText('Médiane')
  await expect(card).toContainText('avec un lieu approximatif')
  await expect(card).toContainText('avec un lieu absent ou non reconnu')
})
