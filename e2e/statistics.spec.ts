import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, openScreen, treeName } from './support.ts'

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
  await openScreen(page, 'Statistiques')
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

/** Un couple, une remariée, un enfant mort petit et des lieux proches ou lointains. */
const household = file(
  ...person('I1', 'Jean /Témoin/', '10 JAN 1800'), '2 PLAC Testigny, Eure, France', '2 SOUR @S1@', '1 SEX M', '1 DEAT', '2 DATE 4 MAR 1835',
  ...person('I2', 'Rose /Fictif/', '5 FEB 1805'), '2 PLAC Villefictive, Eure, France', '1 SEX F', '1 DEAT', '2 DATE 6 MAR 1870',
  ...person('I3', 'Jean Paul /TEMOIN/', '10 MAR 1826'), '2 PLAC Testigny, Eure, France', '1 SEX M', '1 DEAT', '2 DATE 7 APR 1890',
  ...person('I4', 'Rose /Témoin/', '10 APR 1828'), '2 PLAC Testigny, Eure, France', '1 SEX F', '1 DEAT', '2 DATE 1 MAY 1828',
  ...person('I5', 'Louis /Modèle/', '1801'), '2 PLAC Bourg-Modèle, Hainaut, Belgique', '1 SEX M',
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', '1 CHIL @I4@', '1 MARR', '2 DATE 3 FEB 1825',
  '0 @F2@ FAM', '1 HUSB @I5@', '1 WIFE @I2@', '1 MARR', '2 DATE 8 JUN 1837', '0 @S1@ SOUR', '1 TITL Registre fictif',
)
const theme = (page: Page, name: string) => page.getByRole('group', { name: 'Thème' }).getByRole('button', { name }).click()

test('familles, lieux, noms, calendrier et recherche : chaque nombre ouvre sa liste', async ({ page }) => {
  await openStatistics(page, 'Foyer', household, /Jean Paul/)
  const close = () => page.keyboard.press('Escape')

  await theme(page, 'Familles')
  await expect(card(page, 'Enfants par couple')).toContainText('Moyenne2')
  await card(page, 'Enfants par couple').getByRole('button', { name: '1 sans enfant connu' }).click()
  await expect(people(page)).toHaveText([/Louis Modèle/, /Rose Fictif/])
  await close()
  await expect(card(page, 'Intervalle entre naissances')).toContainText('25 mois')
  await card(page, 'Mortalité des enfants').getByRole('button', { name: /avant 1 an : 1 personne/ }).click()
  await expect(people(page)).toHaveText([/Rose Témoin/])
  await close()
  await card(page, 'Veuvages et remariages').getByRole('button', { name: 'Veuves remariées' }).click()
  await expect(people(page)).toHaveText([/Remariage après 2 ans.*Rose Fictif/])
  await close()
  await expectNoSideScroll(page)

  await theme(page, 'Lieux')
  await expect(chart(page, 'Communes de naissance')).toHaveAttribute('aria-label', 'Communes de naissance : Testigny 3, Bourg-Modèle 1, Villefictive 1')
  await card(page, 'Naissances des deux conjoints').getByRole('button', { name: /autre pays : 1 couple/ }).click()
  await expect(people(page)).toHaveText([/Louis Modèle/, /Rose Fictif/])
  await close()
  await expect(card(page, 'Mobilité par génération').getByRole('button', { name: /Génération 1, même commune : 1 personne/ })).toBeVisible()

  await theme(page, 'Noms')
  await expect(chart(page, 'Noms de famille')).toHaveAttribute('aria-label', /Témoin 3/)
  await card(page, 'Prénoms transmis').getByRole('button', { name: 'Garçons nommés comme leur père' }).click()
  await expect(people(page)).toHaveText([/Jean Paul TEMOIN/])
  await close()

  await theme(page, 'Calendrier')
  await card(page, 'Naissances par mois').getByRole('button', { name: '1 sans mois connu' }).click()
  await expect(people(page)).toHaveText([/Louis Modèle/])
  await close()
  await card(page, 'Mariages par mois').getByRole('button', { name: 'Voir le tableau' }).click()
  await expect(card(page, 'Mariages par mois').getByRole('row', { name: /Juin/ })).toContainText('1')

  await theme(page, 'Recherche')
  await card(page, 'Complétude par génération').getByRole('button', { name: 'Génération 2, Naissance : 2 sur 2' }).click()
  await expect(people(page)).toHaveCount(2)
  await close()
  await expect(card(page, 'Faits avec une source')).toContainText('1 sur 11 faits')
  await expectNoSideScroll(page)
})

test('comparer deux sélections, et la longévité des frères et sœurs', async ({ page }) => {
  await openStatistics(page, 'Comparer', household, /Jean Paul/)
  await theme(page, 'Âges')
  await page.getByRole('button', { name: 'Comparer' }).click()
  const second = page.getByRole('group', { name: 'Sélection B', exact: true })
  await second.first().getByLabel('Personnes comparées').click()
  await page.getByRole('option', { name: 'Ancêtres directs' }).click()
  const brief = card(page, 'Comparaison en bref')
  await expect(brief.getByRole('row', { name: /Âge au décès, médiane/ })).toContainText('4 personnes')
  await expect(brief.getByRole('row', { name: /Âge au décès, médiane/ })).toContainText('3 personnes')
  const longevity = page.getByRole('table', { name: 'Longévité comparée' })
  await expect(longevity).toHaveCount(1)
  await expect(longevity.getByRole('row')).toHaveText([/Ancêtres directs.*\(3\)/, /Leurs frères et sœurs.*\(1\)/, /Tous ensemble.*\(4\)/])
  await longevity.getByRole('row', { name: /frères et sœurs/ }).getByRole('button').click()
  await expect(people(page)).toHaveText([/Rose Témoin/])
  await page.reload()
  await expect(people(page)).toHaveText([/Rose Témoin/])
  await page.keyboard.press('Escape')
  await theme(page, 'Familles')
  await expect(card(page, 'Mortalité des enfants')).toHaveCount(2)
  await second.filter({ hasText: 'Mortalité des enfants' }).getByRole('button', { name: /^XIXe siècle, 15 ans ou plus/ }).click()
  await expect(people(page)).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expectNoSideScroll(page)
  await page.getByRole('button', { name: 'Arrêter la comparaison' }).click()
  await expect(card(page, 'Mortalité des enfants')).toHaveCount(1)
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
    for (const [name, last] of [['Familles', 'Veuvages et remariages'], ['Lieux', 'Mobilité par génération'], ['Noms', 'Prénoms transmis'], ['Calendrier', 'Décès par mois'], ['Recherche', 'Faits avec une source']] as const) {
      await theme(page, name)
      await expect(card(page, last)).toBeVisible()
      await shoot(page, `${name.toLowerCase()}-${scheme}`)
      await expectNoSideScroll(page)
    }
  }
  await theme(page, 'Familles')
  await page.getByRole('button', { name: 'Comparer' }).click()
  await expect(card(page, 'Comparaison en bref')).toBeVisible()
  await shoot(page, 'comparaison')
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
  const ages = await measure('[aria-label="Thème"] button:nth-child(2)', 'section[aria-label="Écart d’âge entre conjoints"] svg')
  const others: number[] = []
  for (const [rank, last] of ['Veuvages et remariages', 'Mobilité par génération', 'Prénoms transmis', 'Décès par mois', 'Faits avec une source'].entries()) {
    others.push(await measure(`[aria-label="Thème"] button:nth-child(${rank + 3})`, `section[aria-label="${last}"]`))
  }
  console.log(`Statistiques ouvertes en ${jobs} ms, âges en ${ages} ms, familles, lieux, noms, calendrier et recherche en ${others.join(', ')} ms`)
  const margin = process.env.CI ? 4 : 1
  expect(jobs).toBeLessThan(1500 * margin)
  expect(ages).toBeLessThan(1000 * margin)
  expect(Math.max(...others)).toBeLessThan(1500 * margin)
})
