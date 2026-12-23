import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return
  // Les messages passagers cacheraient une partie de l'écran.
  await expect(page.getByText(/^(Import terminé|Modification enregistrée)$/)).toHaveCount(0)
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true })
}
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name })
const section = (page: Page, name: RegExp) => page.getByRole('region', { name })
const side = (page: Page, who: string, name: string) => page.getByRole('group', { name: `Choix pour ${who}` }).getByRole('button', { name })
const choices = { jean: '12 MAR 1802', pierre: '1770' }
const lines = ({ jean, pierre } = choices, ...more: string[]) => file(
  ...person('I1', 'Pierre /Témoin/', pierre), ...person('I2', 'Anne /Fictif/', '1775'), ...person('I3', 'Jean /Témoin/', jean), ...person('I5', 'Zoé /Voisin/', '1799'),
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@', ...more,
)
const update = async (page: Page, content: string) => {
  await tab(page, 'Accueil').click()
  await page.getByRole('link', { name: 'Mettre à jour avec un fichier' }).click()
  await chooseFile(page, content)
  await expect(page.getByRole('heading', { name: 'Ce que ce fichier change' })).toBeVisible()
}
const lifeOf = async (page: Page, name: RegExp, life: string) => {
  await tab(page, 'Personnes').click()
  await expect(page.getByRole('main').getByRole('link', { name })).toContainText(life)
}

test('comparer un nouveau fichier, choisir, puis revenir en arrière', async ({ page }) => {
  await createTree(page, treeName('Comparer'))
  await chooseFile(page, lines())
  await expect(counter(page, 'Individus')).toHaveText('4')

  // Une correction faite dans l'appli.
  await tab(page, 'Personnes').click()
  await page.getByRole('main').getByRole('link', { name: /Jean Témoin/ }).click()
  await page.getByRole('button', { name: 'Modifier : Naissance' }).click()
  await page.getByRole('dialog').getByLabel('Date').fill('14 mars 1803')
  await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const next = lines({ jean: '2 APR 1804', pierre: '6 MAY 1770' }, '1 CHIL @I4@', ...person('I4', 'Luc /Témoin/', '1809')).replace(/0 @I5@ INDI\n1 NAME Zoé \/Voisin\/\n1 BIRT\n2 DATE 1799\n/, '')
  await update(page, next)
  await expect(page.getByText('1 fiche modifiée dans l’appli')).toBeVisible()
  await expect(section(page, /À départager 1/)).toContainText('14 mars 1803')
  await expect(section(page, /À départager 1/)).toContainText('2 avril 1804')
  await expect(section(page, /Modifié dans le fichier 1/)).toContainText('Pierre Témoin')
  await expect(section(page, /Nouveau dans le fichier 1/)).toContainText('Enfant de Pierre Témoin et Anne Fictif')
  await expect(section(page, /Absent du fichier 1/)).toContainText('Zoé Voisin')
  await expect(side(page, 'Jean Témoin', 'Garder l’appli')).toHaveAttribute('aria-pressed', 'true')
  await expectNoOverflow(page)
  await shot(page, 'comparer')
  await side(page, 'Zoé Voisin', 'Garder').click()
  await expect(side(page, 'Zoé Voisin', 'Garder')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Mettre l’arbre à jour' }).click()
  await expect(counter(page, 'Individus')).toHaveText('5')
  await lifeOf(page, /Jean Témoin/, '1803')

  // Prendre le fichier pour la même date, puis changer d'avis après l'import.
  await update(page, next.replace('2 APR 1804', '3 APR 1804'))
  await side(page, 'Jean Témoin', 'Prendre le fichier').click()
  await page.getByRole('button', { name: 'Mettre l’arbre à jour' }).click()
  await expect(counter(page, 'Individus')).toHaveText('5')
  await lifeOf(page, /Jean Témoin/, '1804')
  await tab(page, 'Accueil').click()
  await page.getByRole('link', { name: 'Revenir en arrière' }).click()
  await page.getByRole('button', { name: 'Revenir à l’état d’avant' }).click()
  await expect(page.getByRole('dialog')).toContainText('redevient exactement comme avant')
  await shot(page, 'retour')
  await page.getByRole('dialog').getByRole('button', { name: 'Revenir à l’état d’avant' }).click()
  await expect(page.getByText('L’arbre est revenu à son état d’avant').first()).toBeVisible()
  await lifeOf(page, /Jean Témoin/, '1803')
})

test('une longue liste s’affiche par morceaux, et un choix vaut pour tous', async ({ page }) => {
  await createTree(page, treeName('Liste'))
  const people = (count: number) => file(...Array.from({ length: count }, (_, rank) => person(`I${rank + 1}`, `Témoin${String.fromCharCode(97 + (rank % 26), 97 + Math.floor(rank / 26))} /Fictif/`, String(1700 + rank))).flat())
  await chooseFile(page, people(2))
  await expect(counter(page, 'Individus')).toHaveText('2')
  await update(page, people(82))
  const added = section(page, /Nouveau dans le fichier 80/)
  await expect(added.getByRole('listitem')).toHaveCount(50)
  await added.getByRole('button', { name: /Afficher la suite/ }).click()
  await expect(added.getByRole('listitem')).toHaveCount(80)
  await added.getByRole('button', { name: 'Tout laisser' }).click()
  await added.getByRole('listitem').first().getByRole('button', { name: 'Ajouter' }).click()
  await page.getByRole('button', { name: 'Mettre l’arbre à jour' }).click()
  await expect(counter(page, 'Individus')).toHaveText('3')
})
