import { expect, test, type Page } from '@playwright/test'
import { file, witnesses } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const dialog = (page: Page) => page.getByRole('dialog')
const photos = (page: Page) => page.getByRole('region', { name: 'Photos' })
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled' })
}

/** Un visage dessiné sur une grande image, comme une photo d'appareil. */
async function drawing(page: Page, name: string, background: string, width = 2600, height = 1800) {
  const url = await page.evaluate(`(() => {
    const canvas = document.createElement('canvas')
    canvas.width = ${width}; canvas.height = ${height}
    const context = canvas.getContext('2d')
    const oval = (color, x, y, rx, ry) => { context.fillStyle = color; context.beginPath(); context.ellipse(x, y, rx, ry, 0, 0, 7); context.fill() }
    context.fillStyle = '${background}'; context.fillRect(0, 0, ${width}, ${height})
    const x = ${width} / 2, y = ${height} * 0.42, r = ${height} * 0.2
    oval('#3b4a5a', x, y + r * 2.6, r * 1.9, r * 1.6)
    oval('#4a3020', x, y - r * 0.2, r * 1.05, r * 1.25)
    oval('#f0c8a0', x, y, r * 0.85, r * 1.1)
    oval('#2b2b2b', x - r * 0.3, y - r * 0.1, r * 0.08, r * 0.1)
    oval('#2b2b2b', x + r * 0.3, y - r * 0.1, r * 0.08, r * 0.1)
    oval('#b5574d', x, y + r * 0.5, r * 0.3, r * 0.08)
    return canvas.toDataURL('image/png')
  })()`)
  return { name, mimeType: 'image/png', buffer: Buffer.from(String(url).split(',')[1]!, 'base64') }
}

async function openJean(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, file(...witnesses))
  await expect(counter(page, 'Individus')).toHaveText('4')
  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Personnes' }).click()
  await page.getByRole('main').getByRole('link', { name: /Jean Témoin/ }).click()
  await expect(title(page)).toHaveText('Jean Témoin')
}
async function choosePhotos(page: Page, button: string, files: Awaited<ReturnType<typeof drawing>>[]) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button, exact: true }).click()
  await (await chooser).setFiles(files)
}
const portraitUrl = (page: Page) => page.locator('header svg.shrink-0 image').getAttribute('href')
/** Largeur réelle d'une image affichée. */
const widthOf = async (page: Page, selector: string) => {
  const address = await page.locator(selector).first().evaluate((one) => one.getAttribute('src') ?? one.getAttribute('href'))
  return page.evaluate(`(async () => { const image = new Image(); image.src = ${JSON.stringify(address)}; await image.decode(); return image.naturalWidth })()`)
}

test('ajouter une photo, en faire le portrait, le retrouver dans l’arbre, puis annuler', async ({ page }) => {
  await openJean(page, 'Portrait')
  await expect(photos(page)).toContainText('Aucune photo')
  await choosePhotos(page, 'Ajouter une photo', [await drawing(page, 'portrait.png', '#cfe3d4')])
  await dialog(page).getByLabel('Légende').fill('Jean devant le moulin')
  await expectNoOverflow(page)
  await shot(page, 'ajout')
  await dialog(page).getByRole('button', { name: 'Enregistrer' }).click()

  // Le cadrage s'ouvre tout seul après une première photo.
  await expect(dialog(page)).toContainText('Cadrer le portrait')
  const frame = dialog(page).getByRole('group', { name: /Cadre du portrait/ })
  const picture = frame.locator('img')
  await expect(picture).toBeVisible()
  const before = await picture.getAttribute('style')
  const zoom = dialog(page).getByRole('slider')
  await zoom.focus()
  for (let step = 0; step < 12; step++) await page.keyboard.press('ArrowRight')
  await expect.poll(() => picture.getAttribute('style')).not.toBe(before)
  const zoomed = await picture.getAttribute('style')
  const box = (await frame.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 15, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => picture.getAttribute('style')).not.toBe(zoomed)
  await expectNoOverflow(page)
  await shot(page, 'cadrage')
  const chosen = await picture.getAttribute('style')
  await dialog(page).getByRole('button', { name: 'Enregistrer le portrait' }).click()
  await expect(dialog(page)).toBeHidden()

  await expect(photos(page).getByText('Jean devant le moulin')).toBeVisible()
  await expect(photos(page).getByText('Portrait', { exact: true })).toBeVisible()
  await expect.poll(() => portraitUrl(page)).toMatch(/\/portrait\?v=\d+$/)
  expect(await widthOf(page, 'header svg.shrink-0 image')).toBe(320)
  // La photo gardée est réduite.
  expect(await widthOf(page, 'section[aria-labelledby="photos-title"] img')).toBe(2000)
  await expectNoOverflow(page)
  await shot(page, 'fiche')

  // Le cadrage choisi est repris.
  await photos(page).getByRole('button', { name: 'Actions : Jean devant le moulin' }).click()
  await page.getByRole('menuitem', { name: 'Recadrer le portrait' }).click()
  await expect.poll(async () => Number.parseFloat(/width: ([\d.]+)/.exec((await picture.getAttribute('style')) ?? '')?.[1] ?? '0'))
    .toBeCloseTo(Number.parseFloat(/width: ([\d.]+)/.exec(chosen ?? '')![1]!), 0)
  await dialog(page).getByRole('button', { name: 'Annuler' }).click()
  await expect(dialog(page)).toBeHidden()

  await page.getByRole('link', { name: 'Voir sa famille en arbre' }).click()
  await expect(page.locator('svg image[href*="/portrait?v="]').first()).toBeVisible()
  expect(await widthOf(page, 'svg image[href*="/portrait?v="]')).toBe(320)
  await shot(page, 'arbre')
  await page.goBack()
  await expect(title(page)).toHaveText('Jean Témoin')

  // Après un rechargement, la photo est toujours là. L'historique l'annule.
  await page.reload()
  await expect(photos(page).getByText('Jean devant le moulin')).toBeVisible()
  await page.getByRole('link', { name: 'Historique' }).click()
  await expect(title(page)).toHaveText('Historique de Jean Témoin')
  await shot(page, 'historique')
  await page.getByRole('button', { name: 'Annuler', exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Rétablir' })).toBeVisible()
  await page.getByRole('link', { name: 'Retour à la fiche' }).click()
  await expect(photos(page).getByText('Jean devant le moulin')).toBeVisible()
  await expect(page.locator('header svg.shrink-0 image')).toHaveCount(0)
})

test('plusieurs photos : légender, agrandir, retirer', async ({ page }) => {
  await openJean(page, 'Plusieurs')
  await choosePhotos(page, 'Ajouter des photos', [
    await drawing(page, 'un.png', '#e6d3c0', 900, 1200), await drawing(page, 'deux.png', '#c9d6ea', 1200, 900),
    { name: 'illisible.heic', mimeType: 'image/heic', buffer: Buffer.from('pas une image') },
  ])
  await expect(dialog(page).getByText(/illisible\.heic.*ne s’ouvre pas/)).toBeVisible()
  await expect(dialog(page).getByLabel('Légende')).toHaveCount(2)
  await dialog(page).getByLabel('Légende').first().fill('Mariage fictif')
  await dialog(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog(page)).toBeHidden()
  await expect(photos(page).getByRole('button', { name: /^Agrandir/ })).toHaveCount(2)

  await photos(page).getByRole('button', { name: 'Actions : Photo sans légende' }).click()
  await shot(page, 'actions')
  await page.getByRole('menuitem', { name: 'Ajouter une légende' }).click()
  await dialog(page).getByLabel('Légende').fill('Au jardin')
  await dialog(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(photos(page).getByText('Au jardin')).toBeVisible()
  await expect(dialog(page)).toBeHidden()

  await photos(page).getByRole('button', { name: 'Agrandir : Mariage fictif' }).click()
  await expect(dialog(page)).toContainText('Mariage fictif')
  await shot(page, 'agrandie')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()

  await photos(page).getByRole('button', { name: 'Actions : Mariage fictif' }).click()
  await page.getByRole('menuitem', { name: 'Retirer la photo' }).click()
  await dialog(page).getByRole('button', { name: 'Retirer la photo' }).click()
  await expect(photos(page).getByRole('button', { name: /^Agrandir/ })).toHaveCount(1)
  await expect(dialog(page)).toBeHidden()
  await expectNoOverflow(page)
  // Le message propose d'annuler aussitôt.
  await page.getByRole('button', { name: 'Annuler', exact: true }).first().click()
  await expect(photos(page).getByText('Mariage fictif')).toBeVisible()
})
