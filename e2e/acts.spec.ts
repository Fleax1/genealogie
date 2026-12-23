import { expect, test, type Page } from '@playwright/test'
import { file, witnesses } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const dialog = (page: Page) => page.getByRole('dialog')
const main = (page: Page) => page.getByRole('main')
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string, fullPage = false) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled', fullPage })
}

/** Une page de registre dessinée, aux noms inventés. */
async function register(page: Page, name: string, heading: string) {
  const url = await page.evaluate(`(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1500; canvas.height = 2000
    const context = canvas.getContext('2d')
    context.fillStyle = '#efe3c6'; context.fillRect(0, 0, 1500, 2000)
    context.strokeStyle = '#cbb98f'; context.strokeRect(330, 60, 1110, 1880)
    context.fillStyle = '#4a3826'; context.font = 'italic 64px serif'
    context.fillText(${JSON.stringify(heading)}, 380, 170)
    context.font = 'italic 44px serif'
    const lines = ['L’an mil huit cent cinquante, le trois février,', 'par devant nous, maire de Testigny,', 'est comparu Luc Témoin, maçon,', 'lequel nous a déclaré que Jean Témoin,', 'fils de défunt Pierre Témoin', 'et de Anne Fictif, fileuse,', 'est décédé ce jour en son domicile.']
    for (let page = 0; page < 3; page++) lines.forEach((line, rank) => context.fillText(line, 380, 270 + page * 560 + rank * 72))
    return canvas.toDataURL('image/png')
  })()`)
  return { name, mimeType: 'image/png', buffer: Buffer.from(String(url).split(',')[1]!, 'base64') }
}
async function pick(page: Page, button: string, files: Awaited<ReturnType<typeof register>>[]) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button, exact: true }).click()
  await (await chooser).setFiles(files)
}
async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, file(...witnesses))
  await expect(counter(page, 'Individus')).toHaveText('4')
}
async function openPerson(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Personnes' }).click()
  await main(page).getByRole('link', { name: new RegExp(name) }).click()
  await expect(title(page)).toHaveText(name)
}
const group = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const choose = async (page: Page, label: string | RegExp, option: string | RegExp) => {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click()
}

test('déposer des images, en saisir une avec les personnes citées, puis la relire', async ({ page }) => {
  await openTree(page, 'Actes')
  await page.getByRole('link', { name: 'Voir les actes' }).click()
  await expect(main(page)).toContainText('Aucun acte pour l’instant')
  await pick(page, 'Déposer des images', [await register(page, 'deces-1850.png', 'Décès, 1850'), await register(page, 'mariage-1812.png', 'Mariages, 1812')])
  await expect(main(page).getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('button', { name: /À rattacher/ })).toHaveAttribute('aria-pressed', 'true')
  await expectNoOverflow(page)
  await shot(page, 'liste')

  await main(page).getByRole('link', { name: /deces-1850/ }).click()
  await expect(title(page)).toHaveText('deces-1850')
  await page.getByRole('link', { name: 'Saisir ce qu’il contient' }).click()
  await expect(page.getByRole('region', { name: 'Images de l’acte' }).locator('img')).toBeVisible()
  await choose(page, 'Sorte d’acte', 'Décès')

  // Tout au clavier : la personne se cherche, la flèche et Entrée la choisissent.
  await page.getByRole('combobox', { name: 'Personne concernée' }).fill('jean tém')
  await expect(page.getByRole('option', { name: /^Jean Témoin/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Changer : Personne concernée' })).toBeVisible()
  await page.getByLabel('Date de l’événement').fill('3 février 1850')
  await page.getByLabel('Lieu', { exact: true }).fill('Testigny')

  // Les parents viennent de l'arbre : il reste à dire s'ils vivent.
  await expect(group(page, 'Père de Jean Témoin')).toContainText('Pierre Témoin')
  await choose(page, 'Père de Jean Témoin : cité, vivant ou décédé', 'Cité, décédé')
  await choose(page, 'Mère de Jean Témoin : cité, vivant ou décédé', 'Cité, vivant')
  await group(page, 'Mère de Jean Témoin').getByLabel('Métier dans l’acte').fill('fileuse')

  await page.getByRole('button', { name: 'Ajouter une personne citée' }).click()
  await choose(page, 'Rôle', 'Déclarant')
  await page.getByRole('combobox', { name: 'Personne citée' }).fill('Luc Témoin')
  await page.getByRole('option', { name: 'Créer la fiche de « Luc Témoin »' }).click()
  await expect(group(page, 'Personne citée').getByLabel('Prénoms')).toHaveValue('Luc')
  await page.getByLabel('Titre').fill('')
  await page.getByLabel('Dépôt').fill('Archives de Testigny')
  await page.getByLabel('Cote').fill('3 E 12')
  await page.getByLabel('Numéro de vue').fill('43')
  await page.getByLabel('Transcription').fill('L’an mil huit cent cinquante, le trois février…')
  await expectNoOverflow(page)
  await shot(page, 'saisie', true)
  await page.getByLabel('Cote').press('Control+Enter')

  await expect(title(page)).toHaveText('Décès de Jean Témoin, 3 février 1850')
  await expect(page.getByRole('region', { name: 'Ce qu’il appuie' })).toContainText('Prouvé')
  await expect(page.getByRole('region', { name: 'Transcription' })).toContainText('le trois février')
  await page.getByRole('button', { name: 'Agrandir' }).click()
  await expect(main(page)).toContainText('150 %')
  await expectNoOverflow(page)
  await shot(page, 'acte')

  await page.getByRole('region', { name: 'Ce qu’il appuie' }).getByRole('link', { name: 'Jean Témoin' }).first().click()
  await expect(title(page)).toHaveText('Jean Témoin')
  const death = main(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name: /^Décès/ }) })
  await expect(death).toContainText('Prouvé')
  await expect(death).toContainText('Père : Pierre Témoin, décédé')
  await expect(death).toContainText('Mère : Anne Fictif, en vie')
  await expectNoOverflow(page)
  await death.scrollIntoViewIfNeeded()
  await shot(page, 'fiche')

  // Pierre était mort avant 1850 : sa période probable s'arrête là.
  await openPerson(page, 'Pierre Témoin')
  await expect(page.getByRole('region', { name: 'Périodes probables' })).toContainText('Déjà décédé : décès de Jean Témoin')
  await shot(page, 'periode')
})

test('garder deux dates contradictoires côte à côte, et préférer l’une', async ({ page }) => {
  await openTree(page, 'Versions')
  await openPerson(page, 'Jean Témoin')
  await main(page).getByRole('link', { name: 'Saisir un acte' }).click()
  await expect(page.getByRole('button', { name: 'Changer : Personne concernée' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Garder « 12 mars 1802/ })).toBeChecked()
  await page.getByLabel('Date de l’événement').fill('14 mars 1803')
  await expect(page.getByRole('radio', { name: /à part, comme autre version/ })).toBeChecked()
  await shot(page, 'versions-saisie')

  // Une saisie commencée ne se perd pas sans question.
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog(page)).toContainText('Quitter sans enregistrer ?')
  await dialog(page).getByRole('button', { name: 'Continuer la saisie' }).click()
  await page.getByRole('button', { name: 'Enregistrer l’acte' }).click()
  await expect(title(page)).toHaveText('Naissance de Jean Témoin, 14 mars 1803')

  await openPerson(page, 'Jean Témoin')
  const other = main(page).getByRole('listitem').filter({ hasText: 'Autre version' })
  await expect(other).toContainText('14 mars 1803')
  await other.scrollIntoViewIfNeeded()
  await shot(page, 'versions-fiche')
  await other.getByRole('button', { name: 'Préférer cette version' }).click()
  await expect(other).toContainText('12 mars 1802')

  // Citer le même acte pour une autre information, en simple hypothèse.
  await page.getByRole('button', { name: 'Citer un acte', exact: true }).last().click()
  await dialog(page).getByLabel('Chercher un acte').fill('1803')
  await dialog(page).getByRole('button', { name: /Naissance de Jean Témoin/ }).click()
  await dialog(page).getByRole('combobox', { name: 'Niveau de confiance' }).click()
  await page.getByRole('option', { name: /Hypothèse/ }).click()
  await expectNoOverflow(page)
  await shot(page, 'sources')
  await dialog(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog(page)).toBeHidden()
  await expect(page.getByRole('button', { name: 'Modifier les sources' })).toBeVisible()

  // Supprimer l'acte garde les dates.
  await page.getByText('Naissance de Jean Témoin, 14 mars 1803').first().click()
  await page.getByRole('link', { name: 'Ouvrir l’acte' }).filter({ visible: true }).first().click()
  await expect(title(page)).toHaveText('Naissance de Jean Témoin, 14 mars 1803')
  await page.getByRole('button', { name: 'Supprimer' }).click()
  await dialog(page).getByRole('button', { name: 'Supprimer' }).click()
  await expect(main(page)).toContainText('Aucun acte pour l’instant')
  await openPerson(page, 'Jean Témoin')
  await expect(main(page)).toContainText('14 mars 1803')
  await main(page).getByRole('link', { name: 'Historique' }).click()
  await expect(main(page)).toContainText('Acte : Naissance de Jean Témoin, 14 mars 1803')
})

test('saisir un mariage avec les parents des deux époux', async ({ page }) => {
  await openTree(page, 'Mariage')
  await page.getByRole('link', { name: 'Saisir un acte' }).click()
  await choose(page, 'Sorte d’acte', 'Mariage')
  await page.getByRole('combobox', { name: 'Premier époux ou épouse' }).fill('jean')
  await page.getByRole('option', { name: /^Jean Témoin/ }).click()
  await page.getByRole('combobox', { name: 'Second époux ou épouse' }).fill('Zoé Inventée')
  await page.getByRole('option', { name: /Créer la fiche/ }).click()
  await choose(page, 'Sexe : Second époux ou épouse', 'Femme')
  await page.getByLabel('Date de l’événement').fill('3/02/1825')
  await page.getByRole('combobox', { name: 'Père de Zoé Inventée' }).fill('Marc')
  // Un texte tapé sans choix est signalé, pas perdu en silence.
  await page.getByRole('button', { name: 'Enregistrer l’acte' }).click()
  await expect(main(page)).toContainText('« Marc » : choisis dans la liste')
  await page.getByRole('combobox', { name: 'Père de Zoé Inventée' }).click()
  await page.getByRole('option', { name: /Créer la fiche/ }).click()
  await expect(group(page, 'Père de Zoé Inventée').getByLabel('Nom de famille')).toHaveValue('Inventée')
  await expectNoOverflow(page)
  await shot(page, 'mariage', true)
  await page.getByRole('button', { name: 'Enregistrer l’acte' }).click()
  await expect(title(page)).toHaveText('Mariage de Jean Témoin et Zoé Inventée, 3 février 1825')
  await openPerson(page, 'Zoé Inventée')
  await expect(main(page)).toContainText('Marc Inventée')
  await expect(main(page)).toContainText('Père de l’épouse : Marc Inventée')
})

/** Place de l'image dans sa zone : x et y en pixels, k pour le zoom. */
const placeOf = async (page: Page) => {
  const style = await page.getByRole('group', { name: 'Image de l’acte, à glisser et à zoomer' }).locator('> div').getAttribute('style')
  const [x, y, k] = [...(style ?? '').matchAll(/-?[\d.]+(?=px|\))/g)].map(([value]) => Number(value))
  return { x: x!, y: y!, k: k! }
}

test('lire un acte en le glissant, sans faire défiler', async ({ page, isMobile }) => {
  await openTree(page, 'Lecture')
  await page.getByRole('link', { name: 'Voir les actes' }).click()
  await pick(page, 'Déposer des images', [await register(page, 'registre.png', 'Décès, 1850')])
  await main(page).getByRole('link', { name: /registre/ }).click()
  const zone = page.getByRole('group', { name: 'Image de l’acte, à glisser et à zoomer' })
  await expect(zone.locator('img')).toHaveJSProperty('complete', true)
  await zone.scrollIntoViewIfNeeded()
  await expect.poll(async () => (await placeOf(page)).k).toBe(1)
  const scrolled = () => page.evaluate('scrollY')
  const before = await scrolled()
  const box = (await zone.boundingBox())!
  const [x, y] = [box.x + box.width / 2, Math.min(box.y + box.height / 2, page.viewportSize()!.height - 120)]

  if (isMobile) {
    const client = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
      client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([left, top], id) => ({ x: left, y: top, id })) })
    // Pincer agrandit, un doigt déplace ensuite dans tous les sens.
    await touch('touchStart', [x - 25, y], [x + 25, y])
    await touch('touchMove', [x - 50, y], [x + 50, y])
    await touch('touchMove', [x - 75, y], [x + 75, y])
    await touch('touchEnd')
    await expect.poll(async () => (await placeOf(page)).k).toBeGreaterThan(1.8)
    const start = await placeOf(page)
    await touch('touchStart', [x, y])
    await touch('touchMove', [x - 20, y - 30])
    await touch('touchMove', [x - 60, y - 90])
    await touch('touchEnd')
    const moved = await placeOf(page)
    expect(moved.x).toBeLessThan(start.x - 30)
    expect(moved.y).toBeLessThan(start.y - 50)
  } else {
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, -400)
    await expect.poll(async () => (await placeOf(page)).k).toBeGreaterThan(1.5)
    const start = await placeOf(page)
    await page.mouse.down()
    await page.mouse.move(x - 40, y - 50)
    await page.mouse.move(x - 100, y - 120)
    await page.mouse.up()
    const moved = await placeOf(page)
    expect(moved.x).toBeCloseTo(start.x - 100, 0)
    expect(moved.y).toBeCloseTo(start.y - 120, 0)
    await zone.focus()
    await page.keyboard.press('ArrowRight')
    expect((await placeOf(page)).x).toBeLessThan(moved.x)
  }
  expect(await scrolled()).toBe(before)
  await shot(page, 'lecture')

  // L'image ne sort jamais de sa zone, et « Tout voir » la montre entière.
  await page.getByRole('button', { name: 'Tout voir' }).click()
  const picture = (await zone.locator('img').boundingBox())!
  const frame = (await zone.boundingBox())!
  expect(picture.y).toBeGreaterThanOrEqual(frame.y - 1)
  expect(picture.y + picture.height).toBeLessThanOrEqual(frame.y + frame.height + 1)
  await expect(page.getByRole('button', { name: 'Réduire' })).toBeDisabled()
  await expectNoOverflow(page)
  await shot(page, 'lecture-entiere')
})
