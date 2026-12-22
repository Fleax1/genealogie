import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

/** SHOTS : dossier où ranger des captures. */
const shoot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return
  await page.waitForTimeout(900)
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true, animations: 'disabled' })
}
const one = (id: string, name: string, sex: string, born: string, died: string, ...rest: string[]) =>
  [...person(id, name, born), '2 PLAC Villefictive, France', `1 SEX ${sex}`, ...(died ? ['1 DEAT', `2 DATE ${died}`] : []), ...rest]
/** Trois générations de fileurs, avec un métier ajouté, une date vague et un vivant. */
const family = file(
  ...one('I1', 'Jean /Témoin/', 'M', '12 MAR 1802', '12 MAR 1850', '1 OCCU fileur', '2 DATE 1830', '2 PLAC Testigny, France', '1 OCCU <b>Maire'),
  ...one('I2', 'Pierre /Témoin/', 'M', '1 FEB 1770', '1 JAN 1830', '1 OCCU Fileur chez Paul Prétexte'),
  ...one('I3', 'Anne /Fictif/', 'F', '1 MAR 1775', 'ABT 1840', '1 OCCU fileuse'),
  ...one('I4', 'Rose /Témoin/', 'F', '4 MAY 1804', '6 JUN 1864', '1 OCCU sans profession'),
  ...one('I5', 'Louis /Témoin/', 'M', '1745', '', '1 OCCU laboureur'),
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 CHIL @I4@', '1 MARR', '2 DATE 3 FEB 1800', '0 @F2@ FAM', '1 HUSB @I5@', '1 CHIL @I2@',
)
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name })
const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const chart = (page: Page, name: string) => card(page, name).locator('.chart-box')
const panel = (page: Page) => page.getByRole('dialog')
const people = (page: Page) => panel(page).getByRole('link')
const expectNoSideScroll = async (page: Page) => expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBe(0)

async function openStatistics(page: Page, label: string, content = family, root = /Jean Témoin/) {
  await createTree(page, treeName(label))
  await chooseFile(page, content)
  await page.getByRole('button', { name: root }).first().click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
  await tab(page, 'Statistiques').click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Statistiques')
}
/** Touche une barre, dans sa bande : à droite pour les métiers, en haut pour les âges. */
async function tapBar(page: Page, name: string, x: number, y: number) {
  await chart(page, name).scrollIntoViewIfNeeded()
  const box = (await chart(page, name).boundingBox())!
  await chart(page, name).click({ position: { x: box.width * x, y: box.height * y } })
}

test('métiers : regroupement, barre touchée, liste et retour depuis une fiche', async ({ page }) => {
  await openStatistics(page, 'Métiers')
  await expect(page.getByRole('button', { name: /Personnes au métier connu/ })).toContainText('connu4')
  await expect(page.getByRole('button', { name: /Personnes sans profession/ })).toContainText('profession1')
  const ranking = card(page, 'Métiers les plus fréquents')
  await expect(chart(page, 'Métiers les plus fréquents')).toHaveAttribute('aria-label', 'Métiers les plus fréquents : Fileur 3, <b>Maire 1, Laboureur 1')
  await tapBar(page, 'Métiers les plus fréquents', 0.7, 1 / 6)
  await expect(panel(page)).toContainText('Fileur')
  await expect(people(page)).toHaveCount(3)
  await expect(people(page).filter({ hasText: 'Anne' })).toContainText('fileuse')
  await people(page).filter({ hasText: 'Anne' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Anne Fictif')
  await page.getByRole('button', { name: 'Retour aux statistiques' }).click()
  await expect(people(page)).toHaveCount(3)
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)

  await ranking.getByRole('button', { name: 'Voir le tableau' }).click()
  await expect(ranking.getByRole('row', { name: /^Fileur/ })).toContainText('3')
  await ranking.getByRole('button', { name: 'Laboureur' }).click()
  await expect(people(page)).toHaveText([/Louis Témoin/])
  await page.goBack()
  await expect(panel(page)).toHaveCount(0)
  await expectNoSideScroll(page)
})

test('métiers par siècle et par commune, transmission et lignée', async ({ page }) => {
  await openStatistics(page, 'Croisé')
  await card(page, 'Métiers par siècle').getByRole('button', { name: 'Fileur, XIXe : 2 personnes' }).click()
  await expect(panel(page)).toContainText('Fileur · XIXe siècle')
  await page.keyboard.press('Escape')
  await card(page, 'Métiers par siècle').getByRole('button', { name: 'Commune' }).click()
  await card(page, 'Métiers par commune').getByRole('button', { name: 'Fileur, Testigny : 1 personne' }).click()
  await expect(people(page)).toHaveText([/Jean Témoin/])
  await page.keyboard.press('Escape')

  const handovers = card(page, 'De parent à enfant')
  await expect(handovers).toContainText('1 sur 2 enfants')
  await handovers.getByRole('button', { name: /Du père au fils/ }).click()
  await expect(people(page)).toHaveText([/Jean Témoin/])
  await page.keyboard.press('Escape')
  await shoot(page, 'petit-arbre')
  const line = card(page, 'Au fil d’une lignée')
  await expect(line.getByRole('listitem')).toHaveText([/Jean Témoin.*comme son père/, /Pierre Témoin.*chez Paul Prétexte/, /Louis Témoin.*laboureur/])
  await line.getByRole('button', { name: 'De mère en mère' }).click()
  await expect(line.getByRole('listitem')).toHaveCount(2)
})

test('âges : effectif, dates imprécises, filtres et « Ancêtres directs »', async ({ page }) => {
  await openStatistics(page, 'Âges')
  await page.getByRole('button', { name: 'Âges' }).click()
  const death = card(page, 'Âge au décès')
  await expect(death).toContainText('Médiane59 ans')
  await expect(death.getByRole('button', { name: '3 personnes', exact: true })).toBeVisible()
  await expect(death).toContainText('Petit effectif')
  await death.getByRole('button', { name: '1 pour date imprécise' }).click()
  await expect(people(page)).toHaveText([/Anne Fictif/])
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await page.getByRole('switch', { name: 'Compter les dates imprécises' }).click()
  await expect(death.getByRole('button', { name: '4 personnes', exact: true })).toBeVisible()
  await page.getByRole('switch', { name: 'Compter les dates imprécises' }).click()

  // Dernière tranche : 60 à 69 ans, Rose seule.
  await tapBar(page, 'Âge au décès', 0.9, 0.5)
  await expect(panel(page)).toContainText('60 à 69 ans')
  await expect(people(page)).toHaveText([/60 ans.*Rose Témoin/])
  await page.keyboard.press('Escape')
  await expect(card(page, 'Écart d’âge entre conjoints').getByRole('button', { name: '1 couple', exact: true })).toBeVisible()

  await expect(death).not.toContainText('assez longtemps')
  await page.getByRole('button', { name: 'Ancêtres directs' }).click()
  await expect(death.getByRole('button', { name: '2 personnes', exact: true })).toBeVisible()
  await expect(death).toContainText('Les ancêtres directs ont tous vécu assez longtemps')
  await page.keyboard.press('a')
  await page.getByLabel('Sexe').click()
  await page.getByRole('option', { name: 'Femmes', exact: true }).click()
  await expect(death.getByRole('button', { name: '1 personne', exact: true })).toBeVisible()
  await page.reload()
  await expect(death.getByRole('button', { name: '1 personne', exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: /^2 personnes$/ })).toBeVisible()
  await expectNoSideScroll(page)
})

test('arbre plus grand, en clair et en sombre', async ({ page }) => {
  await openStatistics(page, 'Démo', generateTree({ individuals: 400, seed: 7 }).gedcom, /(Fictif|Modèle|Témoin|Gabarit)/)
  await page.getByRole('button', { name: 'Fermer' }).click()
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.getByRole('button', { name: 'Métiers', exact: true }).click()
    await expect(chart(page, 'Métiers les plus fréquents').locator('svg')).toBeVisible()
    await shoot(page, `metiers-${scheme}`)
    await page.getByRole('button', { name: 'Âges' }).click()
    await expect(chart(page, 'Âge au décès').locator('svg')).toBeVisible()
    await shoot(page, `ages-${scheme}`)
  }
  await expectNoSideScroll(page)
})

test('50 000 individus : l’écran s’ouvre et répond vite', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  await createTree(page, treeName('Grandes statistiques'))
  await chooseFile(page, generateTree({ individuals: 50_000 }).gedcom)
  await expect(counter(page, 'Individus')).toHaveText(/^50.000$/, { timeout: 90_000 })
  await tab(page, 'Personnes').click()
  await expect(page.getByText(/^50.000 personnes$/)).toBeVisible()
  // Du geste à l'image affichée.
  const measure = (selector: string, isDone: string) => page.evaluate(`new Promise((resolve) => {
    const start = performance.now()
    document.querySelector(${JSON.stringify(selector)}).click()
    const look = () => (document.querySelector(${JSON.stringify(isDone)}) ? setTimeout(() => resolve(Math.round(performance.now() - start))) : requestAnimationFrame(look))
    requestAnimationFrame(look)
  })`) as Promise<number>
  const jobs = await measure('nav[aria-label="Écrans de l’arbre"] a[href$="/statistiques"]', '.chart-box svg')
  const ages = await measure('[aria-label="Thème"] button:last-child', 'section[aria-label="Écart d’âge entre conjoints"] svg')
  console.log(`Statistiques ouvertes en ${jobs} ms, âges en ${ages} ms`)
  const margin = process.env.CI ? 4 : 1
  expect(jobs).toBeLessThan(1500 * margin)
  expect(ages).toBeLessThan(1000 * margin)
})
