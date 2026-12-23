import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { gedcom } from '../tests/support/gedcom.ts'
import { chooseFile, chooseGenerations, counter, createTree, forbidOutsideRequests, inSettings, showAll, treeName, zoomIn } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const someone = (id: string, name: string, sex: string, birth?: string) => [...person(id, name, birth), `1 SEX ${sex}`]
/** Jean, ses parents, ses quatre grands-parents, un oncle, un demi-frère, sa femme et son fils. */
const wide = file(
  ...someone('I1', 'Jean /Témoin/', 'M', '1900'), ...someone('I2', 'Pierre /Témoin/', 'M', '1870'), ...someone('I3', 'Anne /Fictif/', 'F', '1875'),
  ...someone('I4', 'Louis /Témoin/', 'M', '1840'), ...someone('I5', 'Rose /Modèle/', 'F', '1845'), ...someone('I6', 'René /Fictif/', 'M', '1842'),
  ...someone('I7', 'Zoé /Gabarit/', 'F', '1848'), ...someone('I8', 'Noël /Témoin/', 'M', '1872'), ...someone('I9', 'Marc /Prétexte/', 'M', '1868'),
  ...someone('I10', 'Paul /Prétexte/', 'M', '1895'), ...someone('I11', 'Marie /Spécimen/', 'F', '1902'), ...someone('I12', 'Luc /Témoin/', 'M', '1930'),
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '0 @F2@ FAM', '1 HUSB @I4@', '1 WIFE @I5@', '1 CHIL @I2@', '1 CHIL @I8@',
  '0 @F3@ FAM', '1 HUSB @I6@', '1 WIFE @I7@', '1 CHIL @I3@', '0 @F4@ FAM', '1 HUSB @I9@', '1 WIFE @I3@', '1 CHIL @I10@',
  '0 @F5@ FAM', '1 HUSB @I1@', '1 WIFE @I11@', '1 CHIL @I12@',
)

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name })
const card = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name},`) })
const panel = (page: Page) => page.getByRole('complementary', { name: 'Personne choisie' })
const surface = (page: Page) => page.locator('.tree-surface')
const transform = async (page: Page) => {
  const [x, y, k] = (await page.locator('.tree-surface > g').getAttribute('transform'))!.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number)
  return { x: x!, y: y!, k: k! }
}
/** Attend la fin d'une animation. */
async function settled(page: Page) {
  let last = ''
  await expect.poll(async () => {
    const now = JSON.stringify(await transform(page))
    const isStill = now === last
    last = now
    return isStill
  }, { intervals: [120] }).toBe(true)
  return transform(page)
}
const expectNoScroll = async (page: Page) =>
  expect(await page.evaluate('[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]')).toEqual([0, 0])

/** Sur téléphone, oncles et tantes sont repliés au départ. */
async function openUncles(page: Page) {
  if (test.info().project.name === 'téléphone') await inSettings(page, () => page.getByRole('switch', { name: 'Déplier les oncles et tantes' }).click())
}
async function openFamily(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, wide)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByText('Individu racine (Sosa 1)')).toBeVisible()
  await tab(page, 'Famille').click()
  await expect(card(page, 'Jean Témoin')).toBeVisible()
  await settled(page)
}

test('vue famille : choisir, recentrer, ouvrir la fiche et revenir au même endroit', async ({ page }) => {
  await openFamily(page, 'Vue famille')
  await expectNoScroll(page)
  await card(page, 'Pierre Témoin').click()
  await expect(panel(page)).toContainText('Père')
  await expect(panel(page)).toContainText('Sosa 2')
  await panel(page).getByRole('button', { name: 'Centrer' }).click()
  await expect(title(page)).toHaveText('Vue famille de Pierre Témoin')
  await expect(panel(page)).toHaveCount(0)
  await expect(card(page, 'Noël Témoin')).toHaveAttribute('aria-label', /Frère$/)
  await settled(page)

  await zoomIn(page)
  const before = await settled(page)
  await card(page, 'Pierre Témoin').click()
  await panel(page).getByRole('link', { name: 'Ouvrir la fiche' }).click()
  await expect(title(page)).toHaveText('Pierre Témoin')
  await page.getByRole('button', { name: 'Retour à la vue famille' }).click()
  await expect(title(page)).toHaveText('Vue famille de Pierre Témoin')
  const after = await settled(page)
  expect(after.k).toBeCloseTo(before.k, 3)
  expect(after.x).toBeCloseTo(before.x, 0)

  // Le retour du navigateur rend la personne précédente, et une fiche mène à sa vue famille.
  await page.goBack()
  await page.goto(page.url())
  await tab(page, 'Personnes').click()
  await page.getByRole('main').getByRole('link', { name: /Zoé Gabarit/ }).click()
  await page.getByRole('link', { name: 'Sa famille' }).click()
  await expect(title(page)).toHaveText('Vue famille de Zoé Gabarit')
})

test('le bouton « Revenir à » ramène à la racine depuis la vue famille et l’ascendance', async ({ page }) => {
  await openFamily(page, 'Sosa 1')
  const root = page.getByRole('button', { name: 'Revenir à Jean Témoin, Sosa 1' })
  await card(page, 'Pierre Témoin').click()
  await panel(page).getByRole('button', { name: 'Centrer' }).click()
  await expect(title(page)).toHaveText('Vue famille de Pierre Témoin')
  // Reste accessible quand une personne est choisie.
  await settled(page)
  await card(page, 'Pierre Témoin').click()
  await expect(panel(page)).toBeVisible()
  await root.click()
  await expect(title(page)).toHaveText('Vue famille de Jean Témoin')

  // Déjà au centre, ou dans l'ascendance : l'arbre se replace à l'écran.
  for (const screen of ['Famille', 'Ascendance']) {
    await tab(page, screen).click()
    await settled(page)
    await root.click()
    const centered = await settled(page)
    await surface(page).focus()
    for (let turn = 0; turn < 3; turn++) await page.keyboard.press('ArrowLeft')
    expect((await transform(page)).x).toBeGreaterThan(centered.x + 100)
    await root.click()
    expect((await settled(page)).x).toBeCloseTo(centered.x, 0)
  }
  await expect(title(page)).toHaveText('Ascendance de Jean Témoin')
})

test('vue famille : couleurs de branche, générations et collatéraux', async ({ page }) => {
  await openFamily(page, 'Couleurs')
  await openUncles(page)
  await showAll(page)
  await settled(page)
  const bands = page.locator('.tree-card .band')
  await expect(bands).toHaveCount(6)
  await inSettings(page, () => page.getByRole('button', { name: 'Père du père' }).click())
  await expect(bands).toHaveCount(4)
  await page.reload()
  await expect(card(page, 'Jean Témoin')).toBeVisible()
  await inSettings(page, async () => {
    await expect(page.getByRole('button', { name: 'Père du père' })).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('switch', { name: 'Couleurs des branches' }).click()
    await expect(page.getByRole('list', { name: 'Branches' })).toHaveCount(0)
  })
  await expect(bands).toHaveCount(0)

  await inSettings(page, () => page.getByRole('switch', { name: /Frères et sœurs/ }).click())
  await expect(card(page, 'Paul Prétexte')).toHaveCount(0)
  const fewer = (group: string) => inSettings(page, () => page.getByRole('group', { name: group }).getByRole('button', { name: /moins/ }).click())
  await fewer('Générations au-dessus')
  await expect(card(page, 'Louis Témoin')).toHaveCount(0)
  await fewer('Générations en dessous')
  await expect(card(page, 'Luc Témoin')).toHaveCount(0)
  await expect(card(page, 'Pierre Témoin')).toBeVisible()
})

test('vue famille : sur téléphone, une fratrie repliée s’ouvre d’un appui', async ({ page }) => {
  await openFamily(page, 'Fratries')
  const unfold = page.getByRole('button', { name: 'Montrer 1 frère ou sœur de Pierre Témoin' })
  if (test.info().project.name === 'ordinateur') {
    await expect(card(page, 'Noël Témoin')).toBeVisible()
    await inSettings(page, () => page.getByRole('switch', { name: 'Déplier les oncles et tantes' }).click())
  }
  await expect(card(page, 'Noël Témoin')).toHaveCount(0)
  await expect(unfold).toHaveText(/\+1/)
  await unfold.click()
  await expect(unfold).toHaveCount(0)
  await settled(page)
  for (const name of ['Noël Témoin', 'Pierre Témoin']) await expect(card(page, name)).toBeInViewport({ ratio: 0.9 })
})

test('vue famille : souris, molette, clavier et mini-carte', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Gestes de la souris.')
  await openFamily(page, 'Souris')
  const start = await transform(page)
  const box = (await card(page, 'Jean Témoin').boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y - 40, { steps: 5 })
  await page.mouse.up()
  const dragged = await transform(page)
  expect(dragged.x - start.x).toBeCloseTo(60, 0)
  expect(dragged.y - start.y).toBeCloseTo(-40, 0)
  // Un glissement qui part d'une carte ne la choisit pas.
  await expect(panel(page)).toHaveCount(0)

  await page.mouse.wheel(0, -300)
  await expect.poll(async () => (await transform(page)).k).toBeGreaterThan(start.k * 1.2)
  await expectNoScroll(page)

  // Impossible de perdre l'arbre hors de l'écran.
  for (let turn = 0; turn < 4; turn++) {
    await page.mouse.move(300, 500)
    await page.mouse.down()
    await page.mouse.move(1200, 500, { steps: 3 })
    await page.mouse.up()
  }
  const edge = await page.locator('.tree-surface > g').boundingBox()
  expect(edge!.x).toBeLessThan(page.viewportSize()!.width)

  await page.getByRole('button', { name: 'Recentrer' }).click()
  const centered = await settled(page)
  await surface(page).focus()
  await page.keyboard.press('ArrowLeft')
  expect((await transform(page)).x).toBeGreaterThan(centered.x)
  const map = (await page.getByTestId('mini-map').boundingBox())!
  await page.mouse.click(map.x + 20, map.y + map.height / 2)
  expect((await transform(page)).x).toBeGreaterThan(centered.x + 100)

  await card(page, 'Jean Témoin').focus()
  await page.keyboard.press('Enter')
  await expect(panel(page)).toContainText('Jean Témoin')
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
})

test('vue famille : glisser et pincer au doigt', async ({ page }) => {
  test.skip(test.info().project.name !== 'téléphone', 'Gestes du doigt.')
  await openFamily(page, 'Doigts')
  const start = await transform(page)
  const client = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  await touch('touchStart', [200, 500])
  await touch('touchMove', [180, 480])
  await touch('touchMove', [140, 450])
  await touch('touchEnd')
  const moved = await transform(page)
  expect(moved.x).toBeLessThan(start.x - 20)
  expect(moved.y).toBeLessThan(start.y - 15)
  await expect(panel(page)).toHaveCount(0)

  await touch('touchStart', [180, 450], [230, 450])
  await touch('touchMove', [150, 450], [260, 450])
  await touch('touchMove', [120, 450], [290, 450])
  await touch('touchEnd')
  await expect.poll(async () => (await transform(page)).k).toBeGreaterThan(moved.k * 1.5)
  await expectNoScroll(page)
  await page.getByRole('button', { name: 'Revenir à Jean Témoin, Sosa 1' }).tap()
  await settled(page)
  await card(page, 'Jean Témoin').tap()
  await expect(panel(page)).toContainText('Personne centrale')
})

test('« Tout voir » va au bout même si la fenêtre change de taille en route', async ({ page }) => {
  await openFamily(page, 'Taille')
  await openUncles(page)
  const { width, height } = page.viewportSize()!
  const isWhole = async () => {
    await settled(page)
    const boxes = await page.evaluate(`[...document.querySelectorAll('.tree-place')].map((one) => one.getBoundingClientRect().toJSON())`) as { left: number; right: number }[]
    expect(boxes.length).toBeGreaterThanOrEqual(12)
    expect(Math.min(...boxes.map(({ left }) => left))).toBeGreaterThanOrEqual(0)
    expect(Math.max(...boxes.map(({ right }) => right))).toBeLessThanOrEqual(page.viewportSize()!.width)
  }
  await zoomIn(page, 4)
  await settled(page)
  if (test.info().project.name === 'téléphone') await page.getByRole('button', { name: 'Affichage', exact: true }).click()
  // La taille change pendant l'animation, comme quand le bandeau du filtre apparaît.
  await page.evaluate(`new Promise((resolve) => {
    ;[...document.querySelectorAll('button')].find((one) => one.checkVisibility() && (one.ariaLabel ?? one.textContent.trim()) === 'Tout voir').click()
    setTimeout(() => { document.querySelector('main').style.marginTop = '40px'; resolve() }, 100)
  })`)
  await isWhole()
  await page.setViewportSize({ width: width - 60, height })
  await isWhole()

  // Après un geste, un changement de taille garde l'endroit regardé.
  await zoomIn(page)
  const { k } = await settled(page)
  await page.setViewportSize({ width, height })
  expect((await settled(page)).k).toBeCloseTo(k, 5)
})

test('ascendance : numéros, suite des générations et changement de racine', async ({ page }) => {
  await openFamily(page, 'Ascendance')
  await tab(page, 'Ascendance').click()
  await expect(title(page)).toHaveText('Ascendance de Jean Témoin')
  await showAll(page)
  const cards = page.locator('[data-sosa]')
  await expect(cards).toHaveCount(7)
  await expect(page.locator('[data-sosa="7"]')).toHaveAttribute('aria-label', /^Zoé Gabarit,/)
  await expectNoScroll(page)

  await chooseGenerations(page, '2 générations')
  await expect(cards).toHaveCount(3)
  // « +2 » ouvre une génération et amène à l'écran ceux qui apparaissent. Le retour à la racine la referme.
  await page.getByRole('button', { name: 'Afficher les parents d’Anne Fictif' }).click()
  await expect(cards).toHaveCount(7)
  await settled(page)
  for (const sosa of [1, 3, 6, 7]) await expect(page.locator(`[data-sosa="${sosa}"]`)).toBeInViewport({ ratio: 0.9 })
  await page.getByRole('button', { name: 'Revenir à Jean Témoin, Sosa 1' }).click()
  await expect(cards).toHaveCount(3)

  // Les numéros s'écrivent sur demande.
  await expect(page.locator('.tree-card .number')).toHaveCount(0)
  await inSettings(page, () => page.getByRole('switch', { name: 'Numéros Sosa' }).click())
  await expect(page.locator('[data-sosa="3"] .number')).toHaveText('3')

  await page.getByRole('button', { name: 'Affichage', exact: true }).click()
  await page.getByRole('button', { name: 'Changer de racine' }).click()
  await page.getByLabel('Chercher une personne').fill('luc')
  await page.getByRole('button', { name: /Luc Témoin.*Choisir/ }).click()
  await expect(title(page)).toHaveText('Ascendance de Luc Témoin')
  await expect(page.locator('[data-sosa="2"]')).toHaveAttribute('aria-label', /^Jean Témoin,/)
})

test('filtre « Ancêtres directs » : même ensemble partout, gardé pour chaque arbre', async ({ page }) => {
  await openFamily(page, 'Filtre')
  const button = page.getByRole('button', { name: 'Ancêtres directs' })
  const banner = page.getByRole('region', { name: 'Filtre actif' })
  await expect(banner).toHaveCount(0)
  await page.keyboard.press('a')
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(banner).toContainText('Ancêtres directs : 7 personnes sur 12')
  const drawn = page.locator('[data-person]')
  await showAll(page)
  await expect(drawn).toHaveCount(7)

  await tab(page, 'Personnes').click()
  const people = page.getByRole('main').getByRole('link')
  await expect(people).toHaveCount(7)
  await banner.getByLabel('Côté').click()
  await page.getByRole('option', { name: 'Côté maternel' }).click()
  await expect(banner).toContainText('4 personnes sur 12')
  await expect(people).toHaveText([/Anne Fictif/, /René Fictif/, /Zoé Gabarit/, /Jean Témoin/])
  await tab(page, 'Ascendance').click()
  await showAll(page)
  await expect(page.locator('[data-sosa]')).toHaveCount(4)

  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await page.getByLabel('Nom à trouver').fill('temoin')
  await expect(page.getByRole('option')).toHaveText([/Jean Témoin/])
  await page.getByRole('button', { name: 'Fermer la recherche' }).click()

  await page.reload()
  await expect(banner).toContainText('4 personnes sur 12')
  await banner.getByLabel('Première génération').click()
  await page.getByRole('option', { name: '3', exact: true }).click()
  await expect(banner).toContainText('2 personnes sur 12')

  // Une personne hors du filtre reste consultable, avec une mention.
  await page.goto(page.url().replace(/ascendance.*/, 'personnes'))
  await expect(people).toHaveCount(2)
  const { people: everyone } = (await (await page.request.get(page.url().replace('/arbres/', '/api/trees/').replace('/personnes', '/compact'))).json()) as { people: { id: number; given: string }[] }
  await page.goto(`${page.url()}/${everyone.find(({ given }) => given === 'Noël')!.id}`)
  await expect(page.getByText('Cette personne est hors du filtre')).toBeVisible()

  const second = treeName('Sans racine')
  await createTree(page, second, 'Orange')
  await chooseFile(page, wide)
  await expect(counter(page, 'Individus')).toHaveText('12')
  await expect(banner).toHaveCount(0)
  await button.click()
  await expect(page.getByText('Choisis d’abord l’individu racine', { exact: true })).toBeVisible()
  await expect(banner).toHaveCount(0)
})

test('50 000 individus : filtre et dix générations dans les temps', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  // Une ascendance complète sur onze générations, au milieu d'un grand arbre.
  const lines: string[] = []
  const known = 2 ** 11
  for (let sosa = 1; sosa < 50_000 + 1; sosa++) lines.push(`0 @I${sosa}@ INDI`, `1 NAME Rose${sosa} /Fictif ${sosa % 500}/`, `1 SEX ${sosa % 2 ? 'F' : 'M'}`)
  for (let sosa = 1; sosa < known / 2; sosa++) lines.push(`0 @F${sosa}@ FAM`, `1 HUSB @I${2 * sosa}@`, `1 WIFE @I${2 * sosa + 1}@`, `1 CHIL @I${sosa}@`)
  const path = join(await mkdtemp(join(tmpdir(), 'genealogie-ascendance-')), 'grand.ged')
  await writeFile(path, gedcom('7.0', lines.join('\n')))
  await createTree(page, treeName('Grande ascendance'))
  await page.locator('input[type=file]').setInputFiles(path)
  await expect(counter(page, 'Individus')).toHaveText(/^50.000$/, { timeout: 90_000 })
  await page.getByLabel('Chercher une personne').fill('rose1')
  await page.getByRole('button', { name: /^Rose1 / }).click()
  // Sans racine enregistrée, le bouton du filtre renvoie à l'accueil de l'arbre.
  await expect(page.getByRole('region', { name: /Individu racine/ }).getByRole('link', { name: /Rose1/ })).toBeVisible()
  await tab(page, 'Personnes').click()
  await expect(page.getByText(/^50.000 personnes$/)).toBeVisible()

  // Du geste à l'image affichée.
  const measure = (action: string, isDone: string) => page.evaluate(`new Promise((resolve) => {
    const start = performance.now()
    ;(${action})()
    // Vérifié juste avant chaque image : si c'est prêt, elle est affichée dans la foulée.
    const look = () => ((${isDone})() ? setTimeout(() => resolve(performance.now() - start)) : requestAnimationFrame(look))
    requestAnimationFrame(look)
  })`) as Promise<number>
  const filter = await measure(
    `() => document.querySelector('[aria-label="Ancêtres directs"]').click()`,
    `() => /2.047 personnes/.test(document.querySelector('main [role=status]').textContent)`,
  )
  await page.evaluate(`localStorage.setItem('genealogie.ascendance.generations', '10')`)
  await page.reload()
  await expect(page.getByRole('main').getByText(/^2.047 personnes$/)).toBeVisible()
  const ascent = await measure(
    `() => document.querySelector('nav[aria-label="Écrans de l’arbre"] a[href$="/ascendance"]').click()`,
    `() => document.querySelector('[data-sosa="1"]')`,
  )
  const whole = await measure(`() => document.querySelector('[aria-label="Tout voir"]').click()`, `() => document.querySelectorAll('.tree-place').length === 1023`)
  console.log(`Filtre ${Math.round(filter)} ms, dix générations ${Math.round(ascent)} ms, vue d’ensemble ${Math.round(whole)} ms`)
  const margin = process.env.CI ? 4 : 1
  expect(filter).toBeLessThan(100 * margin)
  expect(ascent).toBeLessThan(300 * margin)
})
