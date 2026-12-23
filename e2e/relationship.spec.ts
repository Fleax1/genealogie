import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, showAll, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const someone = (id: string, name: string, sex: string, birth: string) => [...person(id, name, birth), `1 SEX ${sex}`]
const family = (id: string, husband: string, wife: string, ...children: string[]) =>
  [`0 @${id}@ FAM`, `1 HUSB @${husband}@`, `1 WIFE @${wife}@`, '1 MARR Y', ...children.map((child) => `1 CHIL @${child}@`)]
/** Pierre et Anne ont Louis et Rose. Jean, fils de Louis, est le cousin germain de Zoé et issu de germain de Marc, son petit-cousin par alliance de Lise. */
const cousins = file(
  ...someone('I1', 'Pierre /Témoin/', 'M', '1800'), ...someone('I2', 'Anne /Fictif/', 'F', '1805'),
  ...someone('I3', 'Louis /Témoin/', 'M', '1830'), ...someone('I4', 'Rose /Témoin/', 'F', '1832'),
  ...someone('I5', 'Marie /Modèle/', 'F', '1835'), ...someone('I6', 'René /Gabarit/', 'M', '1828'),
  ...someone('I7', 'Jean /Témoin/', 'M', '1860'), ...someone('I8', 'Zoé /Gabarit/', 'F', '1862'),
  ...someone('I9', 'Paul /Prétexte/', 'M', '1858'), ...someone('I10', 'Marc /Prétexte/', 'M', '1890'),
  ...someone('I11', 'Lise /Spécimen/', 'F', '1892'), ...someone('I12', 'Noël /Inventé/', 'M', '1900'),
  ...family('F1', 'I1', 'I2', 'I3', 'I4'), ...family('F2', 'I3', 'I5', 'I7'), ...family('F3', 'I6', 'I4', 'I8'),
  ...family('F4', 'I9', 'I8', 'I10'), ...family('F5', 'I10', 'I11'),
)

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const sentence = (page: Page) => page.getByTestId('link-sentence')
const drawn = (page: Page) => page.locator('[data-person]')
const card = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name},`) })
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name })
const expectNoScroll = async (page: Page) =>
  expect(await page.evaluate('[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]')).toEqual([0, 0])
/** Image de contrôle, seulement quand SHOTS donne un dossier. */
async function shoot(page: Page, name: string) {
  if (!process.env.SHOTS) return
  await mkdir(process.env.SHOTS, { recursive: true })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(process.env.SHOTS, `${name}-${test.info().project.name}.png`) })
}

/** Jean est la racine. */
async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, cousins)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByText('Individu racine (Sosa 1)')).toBeVisible()
}
async function openPerson(page: Page, name: string) {
  await tab(page, 'Personnes').click()
  await page.getByRole('main').getByRole('link', { name: new RegExp(name) }).click()
  await expect(title(page)).toHaveText(name)
}

test('la fiche donne le lien avec la racine et mène au schéma', async ({ page }) => {
  await openTree(page, 'Lien racine')
  await openPerson(page, 'Marc Prétexte')
  const root = page.getByTestId('root-link')
  await expect(root).toHaveText('Neveu à la mode de Bretagne de Jean Témoin, l’individu racine')
  await shoot(page, 'fiche')
  await root.getByRole('link').click()
  await expect(sentence(page)).toHaveText('Marc Prétexte est le neveu à la mode de Bretagne de Jean Témoin, par Pierre Témoin et Anne Fictif.')
  await expect(page.getByText('5e degré')).toBeVisible()
  await expect(page.getByText('du 2e au 3e degré')).toBeVisible()
  await expect(drawn(page)).toHaveCount(7)
  await expectNoScroll(page)
  await shoot(page, 'cousins')

  await page.getByRole('button', { name: 'Inverser les deux personnes' }).click()
  await expect(sentence(page)).toHaveText(/^Jean Témoin est l’oncle à la mode de Bretagne de Marc Prétexte/)
  await card(page, 'Louis Témoin').click()
  const panel = page.getByRole('complementary', { name: 'Personne choisie' })
  await expect(panel).toContainText('Père de Jean Témoin')
  await panel.getByRole('link', { name: 'Ouvrir la fiche' }).click()
  await expect(title(page)).toHaveText('Louis Témoin')
  await expect(root).toHaveText('Père de Jean Témoin, l’individu racine')
  await page.getByRole('button', { name: 'Retour au lien de parenté' }).click()
  await expect(sentence(page)).toHaveText(/^Jean Témoin/)

  // La racine n'a pas de lien avec elle-même, et une personne isolée le dit.
  await openPerson(page, 'Jean Témoin')
  await expect(root).toHaveCount(0)
  await openPerson(page, 'Noël Inventé')
  await expect(root).toHaveText('Aucun lien connu avec l’individu racine')
})

test('« Lien avec… » : choisir l’autre personne, un lien par mariage, aucun lien', async ({ page }) => {
  await openTree(page, 'Lien avec')
  await openPerson(page, 'Lise Spécimen')
  await page.getByRole('link', { name: 'Lien avec…' }).click()
  await expect(page.getByRole('heading', { name: 'Lien avec qui ?' })).toBeVisible()
  await shoot(page, 'choix')
  await page.getByLabel('Chercher une personne').fill('zoe')
  await page.getByRole('button', { name: /Zoé Gabarit.*Choisir/ }).click()
  await expect(sentence(page)).toHaveText('Lise Spécimen est la belle-fille de Zoé Gabarit, comme femme de Marc Prétexte.')
  await expect(page.getByText('Aucun lien de sang connu.')).toBeVisible()
  await expect(drawn(page)).toHaveCount(3)

  await page.getByRole('button', { name: 'Changer Zoé Gabarit' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Jean Témoin, l’individu racine' }).click()
  await expect(sentence(page)).toHaveText(/par alliance|comme femme de Marc Prétexte/)
  await shoot(page, 'alliance')
  await page.getByRole('button', { name: 'Changer Jean Témoin' }).click()
  await page.getByRole('dialog').getByLabel('Chercher une personne').fill('noel')
  await page.getByRole('button', { name: /Noël Inventé.*Choisir/ }).click()
  await expect(sentence(page)).toHaveText('Aucun lien connu entre Lise Spécimen et Noël Inventé, ni par le sang, ni par un mariage.')
  await expect(page.getByRole('group', { name: 'Schéma du lien' })).toHaveCount(0)
  await expectNoScroll(page)
})

test('deux personnes choisies dans l’arbre donnent leur lien, même hors du filtre', async ({ page }) => {
  await openTree(page, 'Lien arbre')
  await tab(page, 'Famille').click()
  const [panel, prompt] = ['Personne choisie', 'Lien de parenté'].map((name) => page.getByRole('complementary', { name }))
  if (test.info().project.name === 'téléphone') await page.getByRole('button', { name: /^Montrer .* de Louis Témoin$/ }).click()
  await showAll(page)
  await card(page, 'Rose Témoin').click()
  await panel!.getByRole('button', { name: 'Lien avec…' }).click()
  await expect(prompt!).toContainText('Lien entre Rose Témoin et…')
  await shoot(page, 'dans-arbre')
  await prompt!.getByRole('button', { name: 'Annuler' }).click()
  await expect(prompt!).toHaveCount(0)
  await panel!.getByRole('button', { name: 'Lien avec…' }).click()
  await card(page, 'Jean Témoin').click()
  await expect(sentence(page)).toHaveText('Rose Témoin est la tante de Jean Témoin, par Pierre Témoin et Anne Fictif.')

  await page.keyboard.press('a')
  await expect(page.getByRole('region', { name: 'Filtre actif' })).toBeVisible()
  await expect(sentence(page)).toHaveText(/^Rose Témoin est la tante/)
  await expect(page.getByText('Recherché dans tout l’arbre')).toBeVisible()

  await tab(page, 'Ascendance').click()
  await card(page, 'Louis Témoin').click()
  await panel!.getByRole('button', { name: 'Lien avec…' }).click()
  await card(page, 'Jean Témoin').click()
  await expect(sentence(page)).toHaveText('Louis Témoin est le père de Jean Témoin.')
})

test('plusieurs liens se choisissent dans une liste, avec leurs réserves', async ({ page }) => {
  await createTree(page, treeName('Liens multiples'))
  // Demi-frère et sœur par leur mère, et leurs pères sont frères. Le second est adoptif.
  await chooseFile(page, file(
    ...someone('I1', 'Pierre /Témoin/', 'M', '1800'), ...someone('I2', 'Anne /Fictif/', 'F', '1805'),
    ...someone('I3', 'Louis /Témoin/', 'M', '1830'), ...someone('I4', 'René /Témoin/', 'M', '1832'), ...someone('I5', 'Rose /Modèle/', 'F', '1835'),
    ...someone('I6', 'Jean /Témoin/', 'M', '1860'), ...someone('I7', 'Zoé /Témoin/', 'F', '1865'), '1 FAMC @F3@', '2 PEDI ADOPTED',
    ...family('F1', 'I1', 'I2', 'I3', 'I4'), ...family('F2', 'I3', 'I5', 'I6'), ...family('F3', 'I4', 'I5', 'I7'),
  ))
  await expect(counter(page, 'Individus')).toHaveText('7')
  await openPerson(page, 'Jean Témoin')
  await page.getByRole('link', { name: 'Lien avec…' }).click()
  await page.getByLabel('Chercher une personne').fill('zoe')
  await page.getByRole('button', { name: /Zoé Témoin.*Choisir/ }).click()
  await expect(sentence(page)).toHaveText('Jean Témoin est le demi-frère de Zoé Témoin par adoption, par Rose Modèle.')
  await expect(page.getByText(/^Demi-parenté/)).toBeVisible()
  await expect(page.getByText(/passe par une adoption/)).toBeVisible()
  const links = page.getByRole('list', { name: 'Liens' }).getByRole('button')
  await expect(links).toHaveText([/Demi-frère.*Rose Modèle.*2e degré/, /Cousin germain.*Pierre Témoin et Anne Fictif.*4e degré/])
  await links.nth(1).click()
  await expect(sentence(page)).toHaveText(/cousin germain/)
  await expect(drawn(page)).toHaveCount(6)
  await shoot(page, 'multiples')
  await expectNoScroll(page)
})
