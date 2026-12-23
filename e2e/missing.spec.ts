import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, inSettings, openScreen, screenLink, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const born = (id: string, name: string, sex: string, date: string, place: string, ...rest: string[]) =>
  [...person(id, name, date), `2 PLAC ${place}`, `1 SEX ${sex}`, ...rest]
const family = file(
  ...born('I1', 'Jean /Témoin/', 'M', '12 MAR 1802', 'Villefictive, France', '1 DEAT', '2 DATE 1850', '1 OCCU fileur'),
  ...born('I2', 'Pierre /Témoin/', 'M', 'ABT 1770', 'Villefictive, France'), ...born('I3', 'Anne /Fictif/', 'F', '1775', 'Testigny'),
  ...born('I4', 'Rose /Témoin/', 'F', '4 MAY 1804', 'Villefictive, France', '1 DEAT', '2 DATE 6 JUN 1806'),
  '0 @I5@ INDI', '1 NAME Zoé /Modèle/', '1 SEX F', '1 CHR', '2 DATE 3 MAR 1990',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 CHIL @I4@', '1 MARR', '2 DATE 3 FEB 1800',
)
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name })
const row = (page: Page, name: string) => page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(name) }) })
const cell = (page: Page, name: string, field: string) => row(page, name).getByRole('button', { name: new RegExp(`^${field} :`) })
const names = (page: Page) => page.getByRole('rowheader')

async function openMissing(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, family)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
  await openScreen(page, 'Lacunes')
  await expect(names(page)).toHaveCount(5)
}
const filterState = async (page: Page, field: string, state: string) => {
  await page.getByRole('button', { name: `Filtrer : ${field}`, exact: true }).click()
  await page.getByRole('checkbox', { name: new RegExp(`^${state}`) }).click()
  await page.keyboard.press('Escape')
}

test('tableau : quatre états, tri, colonnes et aller-retour vers une fiche', async ({ page }) => {
  await openMissing(page, 'Lacunes')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Informations manquantes')
  await expect(cell(page, 'Jean', 'Naissance')).toHaveAttribute('aria-label', 'Naissance : complet, 12 mars 1802')
  await expect(cell(page, 'Pierre', 'Naissance')).toHaveAttribute('aria-label', 'Naissance : imprécis, vers 1770')
  await expect(cell(page, 'Pierre', 'Décès')).toHaveAttribute('aria-label', 'Décès : manquant')
  await expect(cell(page, 'Zoé', 'Décès')).toHaveAttribute('aria-label', 'Décès : sans objet, Personne présumée vivante')
  await expect(cell(page, 'Zoé', 'Naissance')).toContainText('Baptême')
  await expect(cell(page, 'Rose', 'Mariage')).toHaveAttribute('aria-label', 'Mariage : sans objet, Décès avant 15 ans')
  await expect(cell(page, 'Jean', 'Mariage')).toHaveAttribute('aria-label', 'Mariage : sans objet, Aucune union connue')

  await page.getByRole('button', { name: 'Décès', exact: true }).click()
  await expect(names(page)).toHaveText([/Anne/, /Pierre/, /Jean/, /Rose/, /Zoé/])
  await page.getByRole('button', { name: 'Décès', exact: true }).click()
  await expect(names(page)).toHaveText([/Rose/, /Jean/, /Anne/, /Pierre/, /Zoé/])

  await page.getByRole('button', { name: 'Colonnes' }).click()
  await page.getByRole('switch', { name: 'Métier' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('columnheader')).toHaveCount(8)
  await page.getByRole('link', { name: /Jean Témoin/ }).click()
  await page.getByRole('button', { name: 'Retour aux informations manquantes' }).click()
  await expect(page.getByRole('columnheader')).toHaveCount(8)
  expect(await page.evaluate('[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]')).toEqual([0, 0])
})

test('période probable : dans le tableau, son détail et la fiche', async ({ page }) => {
  await createTree(page, treeName('Périodes'))
  // Témoin au mariage de sa fille en 1812, dit décédé à celui de son fils en 1820.
  await chooseFile(page, file(
    ...born('I1', 'Jean /Témoin/', 'M', '1765', 'Testigny', '1 DEAT', '2 DATE BEF 5 MAY 1820'),
    ...born('I2', 'Rose /Témoin/', 'F', '4 MAY 1790', 'Testigny', '1 DEAT', '2 DATE 3 JUN 1850'), '0 @I3@ INDI', '1 NAME Luc /Fictif/', '1 SEX M',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@',
    '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I2@', '1 MARR', '2 DATE 3 FEB 1812', '2 ASSO @I1@', '3 ROLE WITN',
  ))
  await page.getByRole('button', { name: /Rose Témoin/ }).click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
  await openScreen(page, 'Lacunes')
  const death = cell(page, 'Jean', 'Décès')
  await expect(death.getByTestId('period')).toHaveText('entre 1812 et 1820')
  await expect(death).toHaveAttribute('aria-description', 'Période probable : entre 1812 et 1820')
  await expect(cell(page, 'Rose', 'Décès').getByTestId('period')).toHaveCount(0)
  await death.click()
  const detail = page.getByRole('group', { name: 'Décès' })
  await expect(detail).toContainText(/Au plus tôt\s*Témoin : mariage de Luc Fictif et Rose Témoin, 3 février 1812/)
  await expect(detail).toContainText(/Au plus tard\s*Date du fichier, avant le 5 mai 1820/)
  await page.getByRole('button', { name: 'Ignorer', exact: true }).click()
  await expect(death.getByTestId('period')).toHaveCount(0)
  await death.click()
  await page.getByRole('button', { name: 'Signaler à nouveau' }).click()

  await page.getByRole('link', { name: /Jean Témoin/ }).click()
  const search = page.getByRole('region', { name: 'Périodes probables' })
  await expect(search.getByRole('listitem').filter({ hasText: 'Décès' })).toContainText('Entre 1812 et 1820')
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fiche-${test.info().project.name}.png`, fullPage: true })
  await search.getByRole('link', { name: 'Rose Témoin' }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rose Témoin')
  await expect(search).toHaveCount(0)
})

test('filtres combinés avec « Ancêtres directs », enregistrés, puis exportés', async ({ page }) => {
  await openMissing(page, 'Combiné')
  await filterState(page, 'Décès', 'Manquant')
  await expect(names(page)).toHaveText([/Anne/, /Pierre/])
  await page.getByLabel('Événement du lieu').click()
  await page.getByRole('option', { name: 'Né à' }).click()
  await page.getByLabel('Filtrer par commune').fill('villefic')
  await expect(names(page)).toHaveText([/Pierre/])
  await page.getByRole('button', { name: 'Ancêtres directs' }).click()
  await expect(page.getByRole('region', { name: 'Filtre actif' })).toContainText('3 personnes sur 5')
  await page.getByRole('button', { name: 'Enregistrer ce filtre' }).click()
  await page.getByLabel('Nom du filtre').fill('Décès à chercher')
  await page.keyboard.press('Enter')

  await page.getByRole('button', { name: 'Tout effacer' }).click()
  // Même ensemble de personnes que les autres écrans.
  await expect(names(page)).toHaveText([/Anne/, /Jean/, /Pierre/])
  await page.keyboard.press('a')
  await expect(names(page)).toHaveCount(5)
  await page.reload()
  await page.getByRole('button', { name: 'Filtres enregistrés' }).click()
  await page.getByRole('button', { name: 'Décès à chercher', exact: true }).click()
  await expect(names(page)).toHaveText([/Pierre/])
  await expect(page.getByRole('button', { name: 'Ancêtres directs' })).toHaveAttribute('aria-pressed', 'true')

  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exporter en CSV' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/informations manquantes\.csv$/)
  const text = await readFile(await download.path(), 'utf8')
  expect(text).toMatch(/^\uFEFFNom;Prénoms;Sosa;Naissance;/)
  expect(text.split('\r\n')).toHaveLength(3)
  expect(text).toContain('Témoin;Pierre;2;vers 1770;Imprécis;3 février 1800;Complet;;Manquant;')
})

test('information ignorée, gardée après un réimport', async ({ page }) => {
  await openMissing(page, 'Marquage')
  await cell(page, 'Pierre', 'Métier').click()
  await page.getByRole('button', { name: 'Ignorer', exact: true }).click()
  await expect(cell(page, 'Pierre', 'Métier')).toHaveAttribute('aria-label', 'Métier : ignoré')
  await tab(page, 'Accueil').click()
  await page.getByRole('link', { name: 'Mettre à jour avec un fichier' }).click()
  await chooseFile(page, family)
  await page.getByRole('button', { name: 'Mettre l’arbre à jour' }).click()
  await expect(counter(page, 'Individus')).toHaveText('5')
  await openScreen(page, 'Lacunes')
  await cell(page, 'Pierre', 'Métier').click()
  await page.getByRole('button', { name: 'Signaler à nouveau' }).click()
  await expect(cell(page, 'Pierre', 'Métier')).toHaveAttribute('aria-label', 'Métier : manquant')
})

test('pastilles dans les arbres et mise en évidence', async ({ page }) => {
  await openMissing(page, 'Pastilles')
  await tab(page, 'Famille').click()
  const pierre = page.locator('[data-person]').filter({ hasText: 'Pierre' })
  await pierre.click()
  await expect(page.getByRole('complementary', { name: 'Personne choisie' })).toContainText('Manque : décès, métier, père, mère, acte')
  await page.getByRole('complementary', { name: 'Personne choisie' }).getByRole('button', { name: 'Fermer', exact: true }).click()
  // Les pastilles ne viennent que sur demande.
  await expect(pierre.locator('.gap-badge')).toHaveCount(0)
  await inSettings(page, () => page.getByRole('switch', { name: 'Ce qui manque' }).click())
  await expect(pierre).toHaveClass(/has-gaps/)
  await expect(pierre.locator('.gap-badge')).toContainText('5')

  await tab(page, 'Ascendance').click()
  await expect(page.locator('[data-sosa="2"]')).toHaveClass(/has-gaps/)
  await expect(page.locator('[data-sosa="1"] .gap-badge')).toHaveText(/1$/)
  await openScreen(page, 'Lacunes')
  await page.getByRole('button', { name: 'Colonnes' }).click()
  await page.getByRole('switch', { name: 'Acte' }).click()
  await page.keyboard.press('Escape')
  await tab(page, 'Ascendance').click()
  await expect(page.locator('[data-sosa="1"]')).toHaveClass(/has-no-gap/)
})

test('naissances introuvables : ignorées pour plusieurs personnes, puis depuis une fiche', async ({ page }) => {
  await createTree(page, treeName('Introuvables'))
  const unknown = (id: string, name: string, ...rest: string[]) => [`0 @${id}@ INDI`, `1 NAME ${name} /Fictif/`, '1 SEX F', ...rest]
  await chooseFile(page, file(
    ...unknown('I1', 'Aline', '1 BIRT', '2 PLAC Pays fictif', '1 DEAT', '2 DATE 1850'), ...unknown('I2', 'Berthe'), ...unknown('I3', 'Colette', '1 BIRT', '2 DATE ABT 1790'),
    ...born('I4', 'Zoé /Fictif/', 'F', '4 MAY 1804', 'Testigny'), '0 @F1@ FAM', '1 WIFE @I1@', '1 CHIL @I2@',
  ))
  await page.getByRole('button', { name: /Aline Fictif/ }).click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
  await openScreen(page, 'Lacunes')
  await expect(cell(page, 'Aline', 'Acte')).toHaveAttribute('aria-label', 'Acte : manquant, Sans acte : naissance, décès')

  await page.getByRole('button', { name: 'Choisir des personnes' }).click()
  const bar = page.getByRole('region', { name: 'Personnes choisies' })
  const ignore = bar.getByRole('button', { name: 'Ignorer', exact: true })
  await expect(ignore).toBeDisabled()
  await page.getByRole('checkbox', { name: /Aline/ }).check()
  await bar.getByRole('button', { name: 'Tout cocher (4)' }).click()
  await expect(bar).toContainText('4 personnes choisies')
  await page.getByRole('checkbox', { name: /Colette/ }).uncheck()
  const ignoreBirths = async () => {
    await ignore.click()
    await page.getByRole('group', { name: 'Ignorer' }).getByRole('button', { name: /^Naissance\s*2 personnes/ }).click()
  }
  await ignoreBirths()
  await expect(page.getByText('Naissance, 2 personnes', { exact: true })).toBeVisible()
  await expect(cell(page, 'Berthe', 'Naissance')).toHaveAttribute('aria-label', 'Naissance : ignoré')
  await page.getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(cell(page, 'Berthe', 'Naissance')).toHaveAttribute('aria-label', 'Naissance : manquant')
  await ignoreBirths()
  if (process.env.SHOTS) await page.waitForTimeout(600)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/choix-${test.info().project.name}.png` })
  await bar.getByRole('button', { name: 'Terminer' }).click()
  await expect(cell(page, 'Aline', 'Naissance')).toHaveAttribute('aria-label', 'Naissance : ignoré, Événement connu, date inconnue')
  // Le lieu, même vague, reste, et l'acte de naissance n'est plus demandé.
  await expect(cell(page, 'Aline', 'Lieux')).toContainText('Pays fictif')
  await expect(cell(page, 'Aline', 'Acte')).toHaveAttribute('aria-label', 'Acte : manquant, Sans acte : décès')
  await expect(cell(page, 'Berthe', 'Naissance')).toHaveAttribute('aria-label', 'Naissance : ignoré')
  await expect(cell(page, 'Berthe', 'Naissance').getByTestId('period')).toHaveCount(0)
  await expect(cell(page, 'Colette', 'Naissance')).toHaveAttribute('aria-label', 'Naissance : imprécis, vers 1790')
  await filterState(page, 'Naissance', 'Ignoré')
  await expect(names(page)).toHaveText([/Aline/, /Berthe/])

  await page.getByRole('button', { name: 'Choisir des personnes' }).click()
  await bar.getByRole('button', { name: 'Tout cocher (2)' }).click()
  await bar.getByRole('button', { name: 'Signaler à nouveau' }).click()
  await page.getByRole('group', { name: 'Signaler à nouveau' }).getByRole('button', { name: /^Naissance/ }).click()
  await expect(page.getByText('Personne ne correspond à ces filtres.')).toBeVisible()
  await bar.getByRole('button', { name: 'Terminer' }).click()
  await page.getByRole('button', { name: 'Tout effacer' }).click()

  await page.getByRole('link', { name: /Berthe Fictif/ }).click()
  const gaps = page.getByRole('region', { name: 'À chercher' })
  await gaps.getByRole('button', { name: 'Naissance : manquant' }).click()
  await page.getByRole('button', { name: 'Ignorer', exact: true }).click()
  await expect(gaps.getByRole('button', { name: 'Naissance : ignoré' })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fiche-ignoree-${test.info().project.name}.png` })
  await page.reload()
  await gaps.getByRole('button', { name: 'Naissance : ignoré' }).click()
  await page.getByRole('button', { name: 'Signaler à nouveau' }).click()
  await expect(gaps.getByRole('button', { name: 'Naissance : manquant' })).toBeVisible()
})

test('enfant vivant : ni métier ni mariage réclamé avant ses 15 ans', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 12))
  await createTree(page, treeName('Enfant'))
  await chooseFile(page, file(
    ...born('I1', 'Lou /Témoin/', 'F', '2021', 'Testigny'), ...born('I2', 'Paul /Témoin/', 'M', '1990', 'Testigny'),
    '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@',
  ))
  await page.getByRole('button', { name: /Lou Témoin/ }).click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
  await openScreen(page, 'Lacunes')
  await expect(cell(page, 'Lou', 'Métier')).toHaveAttribute('aria-label', 'Métier : sans objet, Moins de 15 ans')
  await expect(cell(page, 'Lou', 'Mariage')).toHaveAttribute('aria-label', 'Mariage : sans objet, Moins de 15 ans')
  await expect(cell(page, 'Paul', 'Métier')).toHaveAttribute('aria-label', 'Métier : manquant')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exporter en CSV' }).click()
  const [header, ...lines] = (await readFile(await (await downloading).path(), 'utf8')).split('\r\n').map((line) => line.split(';'))
  const lou = lines.find((line) => line[1] === 'Lou')!
  expect(lou.slice(header!.indexOf('Métier'), header!.indexOf('Métier') + 2)).toEqual(['', 'Sans objet (moins de 15 ans)'])

  await tab(page, 'Famille').click()
  const card = page.locator('[data-person]').filter({ hasText: 'Lou' })
  const panel = page.getByRole('complementary', { name: 'Personne choisie' })
  await card.click()
  await expect(panel).toContainText('Manque : mère')
  await expect(panel).not.toContainText('acte')
  await expect(card).toHaveAccessibleDescription(/mère/i)

  await page.clock.setFixedTime(new Date(2037, 0, 1, 12))
  await page.reload()
  await card.click()
  await expect(panel).toContainText('Manque : métier, mère, acte')
})

test('50 000 individus : le tableau reste fluide', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  await createTree(page, treeName('Grand tableau'))
  await chooseFile(page, generateTree({ individuals: 50_000 }).gedcom)
  await expect(counter(page, 'Individus')).toHaveText(/^50.000$/, { timeout: 90_000 })
  await tab(page, 'Personnes').click()
  await expect(page.getByText(/^50.000 personnes$/)).toBeVisible()

  // Du geste à l'image affichée.
  const measure = (action: string, isDone: string) => page.evaluate(`new Promise((resolve) => {
    const start = performance.now()
    ;(${action})()
    const look = () => ((${isDone})() ? setTimeout(() => resolve(Math.round(performance.now() - start))) : requestAnimationFrame(look))
    requestAnimationFrame(look)
  })`) as Promise<number>
  await expect(await screenLink(page, 'Lacunes')).toBeVisible()
  const open = await measure(`() => document.querySelector('[role=menu] a[href$="/informations-manquantes"]').click()`, `() => document.querySelector('tbody [data-state]')`)
  const sort = await measure(`() => document.querySelectorAll('thead th button')[1].click()`, `() => document.querySelector('thead th:nth-child(2)[aria-sort]')`)
  // Défile de loin en loin : la durée de chaque pas est celle du dessin de nouvelles lignes.
  const scroll = (await page.evaluate(`(async () => {
    const box = document.querySelector('[role=region][aria-label^="Tableau"]')
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
    let worst = 0
    for (let step = 1; step <= 30; step++) {
      const start = performance.now()
      box.scrollTop = step * 80_000
      await frame()
      await frame()
      worst = Math.max(worst, performance.now() - start)
    }
    return Math.round(worst)
  })()`)) as number
  expect(await page.getByRole('row').count()).toBeLessThan(60)
  await expect(page.locator('tbody [data-state]').first()).toBeAttached()
  console.log(`Tableau ouvert en ${open} ms, trié en ${sort} ms, défilement ${scroll} ms au pire`)
  const margin = process.env.CI ? 4 : 1
  expect(open).toBeLessThan(1000 * margin)
  expect(sort).toBeLessThan(300 * margin)
  expect(scroll).toBeLessThan(150 * margin)
})
