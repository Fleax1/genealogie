import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { file } from '../tests/support/family.ts'
import { readPdf } from '../tests/support/pdf.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => {
  forbidOutsideRequests(page, baseURL)
  // Une règle de sécurité de la page qui bloquerait l'aperçu ne se voit que dans la console.
  page.on('console', (message) => expect(message.text()).not.toMatch(/Content Security Policy/))
})

const facts = (page: Page) => page.getByTestId('facts')
const firstPage = (page: Page) => page.getByRole('img', { name: 'Page 1', exact: true })
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** Vrai si la page dessinée contient autre chose que du blanc. Une page loin de l'écran n'est pas dessinée. */
const isDrawn = (page: Page) => page.evaluate(`(() => {
  const canvas = document.querySelector('canvas[data-page="1"]')
  canvas?.scrollIntoView()
  if (!canvas?.dataset.drawn) return false
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some((value, at) => at % 4 !== 3 && value < 100)
})()`)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return
  await expect(page.getByText('Import terminé')).toHaveCount(0)
  await page.evaluate('scrollTo(0, 0)')
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled', fullPage: true })
}
async function download(page: Page) {
  const waiting = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Télécharger le PDF' }).click()
  const got = await waiting
  return { name: got.suggestedFilename(), ...(await readPdf(readFileSync(await got.path()))) }
}

/** Trois générations fictives, avec de quoi remplir une fiche. */
const someone = (id: number, name: string, sex: string, birth: string, death: string, job = '') => [
  `0 @I${id}@ INDI`, `1 NAME ${name}`, `1 SEX ${sex}`, '1 BIRT', `2 DATE ${birth}`, '2 PLAC Testigny, Seine-Maritime, France', '2 SOUR @S1@', `3 PAGE vue ${id + 10}`,
  ...(job ? [`1 OCCU ${job}`, `2 DATE ${Number(birth.slice(-4)) + 25}`] : []), '1 DEAT', `2 DATE ${death}`, '2 PLAC Villefictive, France',
]
const tree = file(
  ...someone(1, 'Jean Baptiste /Témoin/', 'M', '12 MAR 1832', '4 FEB 1901', 'meunier'), '1 NOTE Il reprend le moulin de son père en 1857, puis le vend à son frère.', '1 RESI', '2 DATE 1872', '2 PLAC Bourg-Fictif, France', '2 NOTE Au recensement, il loge deux apprentis.',
  ...someone(2, 'Pierre /Témoin/', 'M', '1 JUN 1801', '1860', 'meunier'), ...someone(3, 'Anne /Fictif/', 'F', '9 SEP 1805', '1880', 'fileuse'),
  ...someone(4, 'Louis /Témoin/', 'M', '1770', '1829', 'laboureur'), ...someone(5, 'Marie /Modèle/', 'F', '1775', '1840'),
  ...someone(6, 'Rose /Exemple/', 'F', '20 MAY 1835', '1910', 'lingère'), ...someone(7, 'Paul /Témoin/', 'M', '1861', '1930', 'instituteur'), ...someone(8, 'Zoé /Témoin/', 'F', '1864', '1944'),
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 MARR', '2 DATE 7 JUL 1828', '2 PLAC Testigny, Seine-Maritime, France',
  '0 @F2@ FAM', '1 HUSB @I4@', '1 WIFE @I5@', '1 CHIL @I2@', '1 MARR', '2 DATE 1799',
  '0 @F3@ FAM', '1 HUSB @I1@', '1 WIFE @I6@', '1 CHIL @I7@', '1 CHIL @I8@', '1 MARR', '2 DATE 3 OCT 1859', '2 PLAC Bourg-Fictif, France', '2 SOUR @S1@', '3 PAGE vue 43',
  '0 @S1@ SOUR', '1 TITL Registre fictif de Testigny', '1 AUTH Commune de Testigny',
)

test('imprimer une fiche, une famille et une liste d’ascendance', async ({ page }) => {
  await createTree(page, treeName('Impression'))
  await chooseFile(page, tree)
  await expect(counter(page, 'Individus')).toHaveText('8')
  await page.getByLabel('Chercher une personne').fill('jean')
  await page.getByRole('button', { name: /Jean Baptiste Témoin/ }).click()
  await page.getByRole('link', { name: 'Ouvrir la fiche' }).click()
  await page.getByRole('link', { name: 'Imprimer' }).click()

  // L'aperçu arrive seul, et c'est le PDF lui-même.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Imprimer')
  await expect(facts(page)).toContainText('1 page A4')
  await expect(facts(page)).toContainText('Texte de 10 points sur le papier, jamais moins de 8,5')
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'fiche')
  await expectNoOverflow(page)
  const sheet = await download(page)
  expect(sheet.name).toBe('Fiche Jean Baptiste Témoin.pdf')
  for (const word of ['Sosa 1', '12 mars 1832', 'Il reprend le moulin', 'Registre fictif de Testigny']) expect(sheet.text).toContain(word)

  // Une case décochée retire l'information du document.
  await page.getByRole('checkbox', { name: 'Notes' }).click()
  await expect(page.getByRole('status')).toBeHidden()
  await expect.poll(async () => (await download(page)).text).not.toContain('Il reprend le moulin')
  await page.getByRole('checkbox', { name: 'Notes' }).click()

  await page.getByRole('radio', { name: /Fiche familiale/ }).click()
  await expect(page).toHaveURL(/document=famille/)
  await expect.poll(async () => (await download(page)).name).toBe('Fiche familiale Jean Baptiste Témoin et Rose Exemple.pdf')
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'famille')

  await page.getByRole('radio', { name: /Liste d’ascendance/ }).click()
  await page.getByRole('combobox', { name: 'Papier' }).click()
  await page.getByRole('option', { name: /A3/ }).click()
  await expect(facts(page)).toContainText('1 page A3')
  await expect(page.getByRole('checkbox', { name: 'Sources' })).toBeHidden()
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'ascendance')
  await expectNoOverflow(page)
  await page.getByRole('combobox', { name: 'À la' }).click()
  await page.getByRole('option', { name: 'Génération 2' }).click()
  await expect.poll(async () => (await download(page)).text).not.toContain('Louis Témoin')

  // À la taille réelle, une page A3 fait 42 cm : seul l'aperçu défile.
  await page.getByRole('button', { name: 'Taille réelle' }).click()
  await expect.poll(async () => Math.round((await firstPage(page).boundingBox())!.width / 10)).toBe(159)
  await expectNoOverflow(page)
})

test('imprimer un arbre dessiné, de la page à l’affiche', async ({ page }) => {
  await createTree(page, treeName('Affiche'))
  await chooseFile(page, tree)
  await expect(counter(page, 'Individus')).toHaveText('8')
  await page.getByRole('link', { name: 'Imprimer' }).click()
  await page.getByLabel('Chercher une personne').fill('paul')
  await page.getByRole('button', { name: /Paul Témoin/ }).click()

  await page.getByRole('radio', { name: /Arbre d’ascendance/ }).click()
  await expect(page).toHaveURL(/document=arbre-ascendance/)
  await expect(facts(page)).toContainText('1 page A4')
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'arbre')
  await expectNoOverflow(page)
  const ascent = await download(page)
  expect(ascent.name).toBe('Arbre d’ascendance Paul Témoin.pdf')
  for (const word of ['Ascendance de Paul Témoin', 'Louis Témoin', 'Père du père', 'Arrière-grands-parents']) expect(ascent.text).toContain(word)

  // Le format, le style et les couleurs se changent, et l'aperçu suit.
  await page.getByRole('combobox', { name: 'Papier' }).click()
  await page.getByRole('option', { name: /A0/ }).click()
  await page.getByRole('combobox', { name: 'Style' }).click()
  await page.getByRole('option', { name: 'Décoratif' }).click()
  await expect(facts(page)).toContainText('1 page A0')
  await expect.poll(async () => Math.max(...(await download(page)).pages.flatMap(({ width, height }) => [width, height]))).toBe(1189)
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'affiche')
  await page.getByRole('combobox', { name: 'Style' }).click()
  await page.getByRole('option', { name: /Noir et blanc/ }).click()
  await expect(page.getByRole('checkbox', { name: 'Couleurs des branches' })).toBeHidden()

  await page.getByRole('combobox', { name: 'Style' }).click()
  await page.getByRole('option', { name: 'Sobre' }).click()
  await page.getByRole('radio', { name: /Roue d’ascendance/ }).click()
  await expect.poll(async () => (await download(page)).name).toBe('Roue d’ascendance Paul Témoin.pdf')
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'roue')
  await page.getByRole('combobox', { name: 'Jusqu’à la' }).click()
  await page.getByRole('option', { name: 'Génération 2' }).click()
  await expect.poll(async () => (await download(page)).text).not.toContain('Anne')

  await page.getByRole('radio', { name: /Arbre de descendance/ }).click()
  await expect.poll(async () => (await download(page)).text).toContain('Descendance de Paul Témoin')

  // Une affiche n'existe pas pour une fiche : le papier revient à la maison.
  await page.getByRole('radio', { name: /Fiche individuelle/ }).click()
  await expect(facts(page)).toContainText('1 page A4')
  await expectNoOverflow(page)
})

test('imprimer un lien de parenté, les statistiques et les lacunes', async ({ page }) => {
  await createTree(page, treeName('Bilan'))
  await chooseFile(page, tree)
  await expect(counter(page, 'Individus')).toHaveText('8')
  const home = page.url()

  // Le lien se choisit aussi depuis la page « Imprimer ».
  await page.getByRole('link', { name: 'Imprimer' }).click()
  await page.getByLabel('Chercher une personne').fill('paul')
  await page.getByRole('button', { name: /Paul Témoin/ }).click()
  await page.getByRole('radio', { name: /Lien de parenté/ }).click()
  await expect(page.getByText('Choisis la seconde personne.')).toBeVisible()
  await page.getByLabel('Chercher une personne').fill('louis')
  await page.getByRole('button', { name: /Louis Témoin/ }).click()
  await expect(page).toHaveURL(/document=lien.*avec=/)
  await expect(facts(page)).toContainText('1 page A4')
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'lien')
  await expectNoOverflow(page)
  const link = await download(page)
  expect(link.name).toBe('Lien de parenté Paul Témoin et Louis Témoin.pdf')
  for (const word of ['Paul Témoin', 'Pierre Témoin', 'Jean Baptiste Témoin']) expect(link.text).toContain(word)
  // Une adresse gardée redonne le même document.
  await page.reload()
  await expect(facts(page)).toContainText('1 page A4')

  // Les statistiques partent des réglages de leur écran.
  await page.goto(`${home}/statistiques`)
  await page.getByRole('button', { name: 'Familles', exact: true }).click()
  await page.getByRole('link', { name: 'Imprimer' }).click()
  await expect(page.getByTestId('people')).toHaveText('tout l’arbre')
  await expect(page.getByRole('checkbox', { name: 'Familles' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Métiers' })).not.toBeChecked()
  await expect(facts(page)).toContainText('A4')
  const families = await download(page)
  expect(families.name).toMatch(/^Statistiques Bilan.*\.pdf$/)
  expect(families.text).toContain('Enfants par couple')
  expect(families.text).not.toContain('Prénoms transmis')
  await page.getByRole('checkbox', { name: 'Familles' }).click()
  await expect(page.getByText('Choisis au moins un thème.')).toBeVisible()
  for (const name of ['Métiers', 'Âges']) await page.getByRole('checkbox', { name }).click()
  await expect.poll(async () => (await page.getByRole('link', { name: 'Télécharger le PDF' }).count()) > 0 && (await download(page)).text).toContain('Âge au décès')
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'statistiques')
  await expectNoOverflow(page)

  // Les lacunes aussi : le filtre de l'écran se retrouve sur la feuille.
  await page.goto(`${home}/informations-manquantes`)
  await page.getByLabel('Filtrer par nom').fill('témoin')
  await page.getByRole('link', { name: 'Imprimer' }).click()
  await expect(page.getByTestId('people')).toHaveText('nom « témoin »')
  await expect(facts(page)).toContainText('A4')
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'lacunes')
  await expectNoOverflow(page)
  const gaps = await download(page)
  expect(gaps.name).toMatch(/^Informations manquantes Bilan.*\.pdf$/)
  expect(gaps.text).toContain('Zoé Témoin')
  expect(gaps.text).toContain('À trouver')
  // Écartée par le filtre, elle reste nommée comme mère.
  expect(gaps.text).not.toContain('1835 – 1910')
})

test('faire un livre de famille, avec un titre et un mot pour commencer', async ({ page }) => {
  await createTree(page, treeName('Livre'))
  await chooseFile(page, tree)
  await expect(counter(page, 'Individus')).toHaveText('8')
  await page.getByRole('link', { name: 'Imprimer' }).click()
  await page.getByLabel('Chercher une personne').fill('paul')
  await page.getByRole('button', { name: /Paul Témoin/ }).click()

  await page.getByRole('radio', { name: /Livre de famille/ }).click()
  await expect(page).toHaveURL(/document=livre/)
  await expect(facts(page)).toContainText(/\d+ pages A4/)
  await expect(page.getByRole('combobox', { name: 'Style' })).toContainText('Décoratif')
  await expect(page.getByRole('combobox', { name: 'Papier' })).toHaveCount(0)
  const book = await download(page)
  expect(book.name).toBe('Les ancêtres de Paul Témoin.pdf')
  expect(book.isInside).toBe(true)
  for (const word of ['Sommaire', 'Ses grands-parents', 'Index des personnes', 'Registre fictif de Testigny']) expect(book.text).toContain(word)

  await page.getByLabel('Titre du livre').fill('Nos racines')
  await page.getByLabel('Un mot pour commencer').fill('À mes cousins.')
  await page.getByLabel('Titre du livre').focus()
  await expect.poll(async () => (await download(page)).text).toMatch(/À mes cousins\./)
  await expect.poll(() => isDrawn(page)).toBe(true)
  await shot(page, 'livre')
  await expectNoOverflow(page)
  expect((await download(page)).name).toBe('Nos racines.pdf')

  // Sans les sources, les actes n'ont plus de case. Un livre de descendance raconte déjà les frères et sœurs.
  await expect(page.getByRole('checkbox', { name: 'Images et textes des actes' })).toBeVisible()
  await page.getByRole('checkbox', { name: 'Sources', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Images et textes des actes' })).toHaveCount(0)
  await expect.poll(async () => (await download(page)).text).not.toContain('Registre fictif')
  await page.getByRole('radio', { name: 'Ses descendants', exact: true }).click()
  await expect(page).toHaveURL(/sens=descendants/)
  await expect(page.getByRole('checkbox', { name: 'Frères et sœurs' })).toHaveCount(0)
  await expect(page.getByLabel('Titre du livre')).toHaveValue('')
  await expect.poll(async () => (await download(page)).name).toBe('Les descendants de Paul Témoin.pdf')

  // Les mots de chaque livre et ses réglages sont gardés, sans toucher à ceux des autres documents.
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Ses descendants', exact: true })).toBeChecked()
  await page.getByRole('radio', { name: 'Ses ancêtres', exact: true }).click()
  await expect(page.getByLabel('Titre du livre')).toHaveValue('Nos racines')
  await expect(page.getByRole('checkbox', { name: 'Sources', exact: true })).not.toBeChecked()
  await page.getByRole('checkbox', { name: 'Masquer les personnes vivantes' }).click()
  await expect.poll(async () => (await download(page)).text).toContain('Nos racines')
  await page.getByRole('radio', { name: /Fiche individuelle/ }).click()
  await expect(page.getByRole('combobox', { name: 'Style' })).toContainText('Sobre')
  await expect(page.getByRole('checkbox', { name: 'Sources', exact: true })).toBeChecked()
  await expectNoOverflow(page)
})
