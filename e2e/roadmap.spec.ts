import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'
import { chooseFile, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await page.waitForTimeout(6000)
  await page.evaluate('scrollTo(0, 0)')
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true })
}
const expectNoOverflow = async (page: Page) => expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0)

const first = file(
  ...person('I1', 'Jean /Témoin/', '12 MAR 1832'), '2 PLAC Rouen, Seine-Maritime, France', '1 SEX M', '1 DEAT', '2 DATE 1890', '2 PLAC Évreux, Eure, France',
  ...person('I2', 'Pierre /Témoin/', '1801'), '2 PLAC Rouen, Seine-Maritime, France', '1 SEX M', '1 DEAT', '2 DATE 1860', '2 PLAC Villefictive',
  ...person('I3', 'Anne /Fictif/', '4 MAY 1805'), '2 PLAC Dieppe, Seine-Maritime, France', '1 SEX F', '1 DEAT', '2 DATE 1870',
  ...person('I5', 'Rose /Témoin/', '1834'), '2 PLAC Rouen, Seine-Maritime, France', '1 SEX F', '1 DEAT', '2 DATE 1836',
  ...person('I6', 'Marc /Modèle/', '1840'), '2 PLAC Arras, Pas-de-Calais, France', '1 SEX M', '1 DEAT', '2 DATE 1890', '2 PLAC Pologne',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 CHIL @I5@', '1 MARR', '2 DATE 7 JAN 1830', '2 PLAC Dieppe, Seine-Maritime, France',
)
const second = file(...person('I1', 'Louis /Modèle/', '1828'), '2 PLAC Rouen (76)', '1 SEX M', '1 DEAT', '2 DATE 1899', '2 PLAC Gand, Belgique')

/** Deux arbres neufs, et la liste réduite à eux : les autres essais partagent la même base. */
async function openRoadmap(page: Page) {
  const names = [treeName('En ligne A'), treeName('En ligne B')]
  const ids: string[] = []
  for (const [rank, name] of names.entries()) {
    await createTree(page, name, rank === 0 ? 'Bleu' : 'Rose')
    await chooseFile(page, rank === 0 ? first : second)
    await page.getByRole('button', { name: rank === 0 ? /Jean Témoin/ : /Louis Modèle/ }).click()
    await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
    ids.push(/arbres\/(\d+)/.exec(page.url())![1]!)
  }
  await page.goto(`/archives-en-ligne?arbres=${ids.join(',')}&depuis=${ids[0]}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Chercher en ligne')
  return { names, ids }
}
const stop = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const SEINE = 'Archives départementales de la Seine-Maritime'

test('la liste réunit les arbres par site en ligne, et se filtre', async ({ page }) => {
  const { names } = await openRoadmap(page)
  const seine = stop(page, SEINE)
  // Le site le plus chargé est ouvert. Les autres montrent leur nombre.
  await expect(seine.getByRole('button', { name: SEINE })).toHaveAttribute('aria-expanded', 'true')
  const rouen = seine.getByRole('region', { name: 'Rouen' })
  await expect(rouen).toContainText('Jean Témoin')
  await expect(rouen).toContainText('Louis Modèle')
  for (const name of names) await expect(rouen.getByText(name).first()).toBeVisible()
  await expect(stop(page, 'Archives : Belgique')).toContainText('1 acte, 1 commune')
  await expect(stop(page, 'Département à préciser')).toBeVisible()
  // Un lien vers le vrai site, sans prévenir ce site d'où l'on vient.
  const link = page.getByRole('link', { name: `Ouvrir le site : ${SEINE}` })
  await expect(link).toHaveAttribute('href', 'https://www.archivesdepartementales76.net/archive/resultats/etatcivil/n:113?type=etatcivil')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  // Et un autre par commune, avec ce que le site dit de ses années.
  const registers = rouen.getByRole('link', { name: 'Ouvrir les registres : Rouen' })
  await expect(registers).toHaveAttribute('href', /RECH_commune=Rouen&/)
  await expect(registers).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(seine).toContainText('ne connaît pas les années en ligne')
  await expect(seine.getByRole('link', { name: 'Accueil du site' })).toHaveAttribute('href', 'https://www.archivesdepartementales76.net/')
  const eure = stop(page, 'Archives départementales de l’Eure')
  await eure.getByRole('button').click()
  await expect(eure).toContainText('1925')
  await expect(eure.getByRole('link', { name: 'Ouvrir les registres : Évreux' })).toHaveAttribute('href', /archives\.eure\.fr\/search\/results/)
  // Un site coupé et un pays sans site connu le disent.
  const closed = stop(page, 'Archives départementales du Pas-de-Calais')
  await expect(closed).toContainText('Site coupé')
  await closed.getByRole('button').click()
  await expect(closed).toContainText('sans date de retour')
  const abroad = stop(page, 'Archives : Pologne')
  await abroad.getByRole('button').click()
  await expect(abroad).toContainText('ne connaît pas de site officiel')
  await expect(abroad.getByRole('link', { name: /Ouvrir le site/ })).toHaveCount(0)
  await expectNoOverflow(page)
  await shot(page, 'en-ligne')

  // Un arbre s'enlève et se remet.
  const trees = page.getByRole('group', { name: 'Arbres' })
  await trees.getByRole('button', { name: names[1]! }).click()
  await expect(stop(page, 'Archives : Belgique')).toHaveCount(0)
  await expect(rouen).not.toContainText('Louis Modèle')
  await trees.getByRole('button', { name: names[1]! }).click()
  await expect(rouen).toContainText('Louis Modèle')

  // Rose n'est pas une ancêtre : elle ne reste que comme piste, pour le lieu d'un parent.
  const rose = rouen.getByText('1834 – 1836')
  await expect(rose.first()).toBeVisible()
  await page.getByRole('checkbox', { name: 'Ancêtres directs seulement' }).check()
  await expect(rose).toHaveCount(0)
  await page.getByLabel('Filtrer par nom ou commune').fill('evreux')
  await expect(stop(page, 'Archives départementales de l’Eure')).toContainText('Jean Témoin')
  await expect(seine).toHaveCount(0)
  await page.getByLabel('Filtrer par nom ou commune').fill('')

  // Revenir d'une fiche retrouve les mêmes choix.
  await rouen.getByRole('link', { name: 'Louis Modèle' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Louis Modèle')
  await page.goBack()
  await expect(page.getByRole('checkbox', { name: 'Ancêtres directs seulement' })).toBeChecked()
})

test('un registre noté depuis la liste ferme la recherche, dans son arbre seulement', async ({ page }) => {
  await openRoadmap(page)
  const rouen = stop(page, SEINE).getByRole('region', { name: 'Rouen' })
  const louis = rouen.getByRole('listitem').filter({ hasText: 'Louis Modèle' })
  await louis.getByRole('button', { name: 'Noter un registre lu' }).click()
  const editor = page.getByRole('dialog')
  await expect(editor.getByRole('list', { name: 'Personnes cherchées' })).toContainText('Louis Modèle')
  await editor.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(louis).toHaveCount(0)
  await expect(rouen).toContainText('Jean Témoin')

  // Les onglets de l'arbre d'où l'on vient restent là.
  const tabs = page.getByRole('navigation', { name: 'Recherche en archives' })
  await expect(tabs.getByRole('link', { name: 'Sites en ligne' })).toHaveAttribute('aria-current', 'page')
  await tabs.getByRole('link', { name: 'Journal' }).click()
  await expect(page.getByRole('heading', { name: 'Ton journal est vide' })).toBeVisible()
  await page.goto('/')
  await page.getByRole('link', { name: 'Chercher en ligne' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Chercher en ligne')
})

test('50 000 individus : la recherche en ligne reste fluide', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  await createTree(page, treeName('Grand arbre feuille'))
  await chooseFile(page, generateTree({ individuals: 50_000 }).gedcom)
  await expect(page.getByText('Rapport d’import')).toBeVisible({ timeout: 90_000 })
  const id = /arbres\/(\d+)/.exec(page.url())![1]!
  await page.goto(`/archives-en-ligne?arbres=${id}`)
  await expect(page.getByRole('status').filter({ hasText: /acte.*en ligne/ })).toBeVisible({ timeout: 60_000 })
  const typing = Date.now()
  await page.getByLabel('Filtrer par nom ou commune').fill('zzzz')
  await expect(page.getByText('Aucun acte à chercher avec ces choix.')).toBeVisible()
  const filtered = Date.now() - typing
  console.log(`recherche en ligne, 50 000 individus : filtre ${filtered} ms`)
  expect(filtered).toBeLessThan(1000 * (process.env.CI ? 4 : 1))
})
