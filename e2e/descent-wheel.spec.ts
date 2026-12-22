import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { gedcom } from '../tests/support/gedcom.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const FATHERS = ['Jean', 'Pierre', 'Louis', 'René', 'Noël', 'Paul', 'Marc', 'Luc', 'Étienne', 'Joseph', 'Anselme', 'Mathurin']
const MOTHERS = ['Marie', 'Anne', 'Rose', 'Zoé', 'Jeanne', 'Perrine', 'Cécile', 'Hélène', 'Adèle', 'Lise', 'Simone', 'Marthe']
const SURNAMES = ['Témoin', 'Fictif', 'Modèle', 'Gabarit', 'Spécimen', 'Prétexte', 'Inventé', 'Exemplaire']
const family = (id: string, husband: string, wife: string, ...children: string[]) =>
  [`0 @${id}@ FAM`, `1 HUSB @${husband}@`, `1 WIFE @${wife}@`, ...children.map((child) => `1 CHIL @${child}@`)]

/** Ascendance de Jean Témoin sur cinq générations, sans les parents du Sosa 11. */
const ancestry = Array.from({ length: 31 }, (_, index) => index + 1).filter((sosa) => sosa !== 22 && sosa !== 23)
/** Une lignée d'hommes porte le même nom. */
const surnameOf = (sosa: number) => {
  let one = sosa
  while (one % 2 === 0) one /= 2
  return SURNAMES[one === 1 ? 0 : 1 + (one >> 1) % 7]!
}
const generationOf = (sosa: number) => Math.floor(Math.log2(sosa))
const nameOf = (sosa: number) => `${(sosa === 1 || sosa % 2 === 0 ? FATHERS : MOTHERS)[(sosa >> 1) % 12]!} /${surnameOf(sosa)}/`
const cousins: [id: string, name: string, birth: string, sex: string][] = [
  ['A', 'Rose /Témoin/', '1858', 'F'], ['B', 'Louis /Témoin/', '1870', 'M'], ['C', 'Alice /Témoin/', '1885', 'F'], ['D', 'Georges /Témoin/', '1895', 'M'],
  ['E', 'Paul /Modèle/', '1855', 'M'], ['G', 'Marthe /Modèle/', '1882', 'F'], ['H', 'Émile /Modèle/', '1880', 'M'], ['K', 'Simone /Fictif/', '1925', 'F'],
]
const deep = file(
  ...ancestry.flatMap((sosa) => [...person(`I${sosa}`, nameOf(sosa), String(1950 - 30 * generationOf(sosa))), `1 SEX ${sosa === 1 || sosa % 2 === 0 ? 'M' : 'F'}`]),
  ...cousins.flatMap(([id, name, birth, sex]) => [...person(id, name, birth), `1 SEX ${sex}`]),
  ...ancestry.filter((sosa) => sosa < 16 && sosa !== 11).flatMap((sosa) =>
    // Le Sosa 8 a trois enfants, donnés dans le désordre, et le Sosa 4 aussi.
    family(`F${sosa}`, `I${2 * sosa}`, `I${2 * sosa + 1}`, ...({ 1: ['K', 'I1'], 4: ['C', 'D', 'I4', 'A', 'B'].slice(3).concat('I4'), 2: ['D', 'I2', 'C'] }[sosa] ?? [`I${sosa}`]))),
  ...family('FE', 'E', 'A', 'G', 'H'),
)
const ROOT = 'Jean Témoin'
/** Sosa 16, tout en haut de la lignée des pères. */
const FIRST = nameOf(16).replaceAll('/', '')

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name })
const panel = (page: Page) => page.getByRole('complementary', { name: 'Personne choisie' })
const numbered = (page: Page, number: string) => page.locator('.tree-card').filter({ has: page.locator(`[data-number="${number}"]`) })
const sector = (page: Page, sosa: number) => page.locator(`[data-sosa="${sosa}"]`)
const transform = async (page: Page) => {
  const [x, y, k] = (await page.locator('.tree-surface > g').getAttribute('transform'))!.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number)
  return { x: x!, y: y!, k: k! }
}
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
/** Image de contrôle, seulement quand SHOTS donne un dossier. */
async function shoot(page: Page, name: string) {
  if (!process.env.SHOTS) return
  await mkdir(process.env.SHOTS, { recursive: true })
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(process.env.SHOTS, `${name}-${test.info().project.name}.png`) })
}

async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, deep)
  await page.getByLabel('Chercher une personne').fill('jean temoin')
  await page.getByRole('button', { name: /^Jean Témoin.*1950/ }).click()
  await expect(page.getByText('Individu racine (Sosa 1)')).toBeVisible()
}
const choose = (page: Page, sosa: number) => sector(page, sosa).dispatchEvent('click')

test('descendance : part du plus lointain ancêtre, avec numéros, suite et retour au Sosa 1', async ({ page }) => {
  await openTree(page, 'Descendance')
  await tab(page, 'Descendance').click()
  await expect(title(page)).toHaveText(`Descendance de ${FIRST}`)
  await settled(page)
  await expectNoScroll(page)
  await expect(tab(page, 'Descendance')).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'Tout voir' }).click()
  await settled(page)
  await shoot(page, 'descendance')
  // Rangés par naissance, pas dans l'ordre du fichier.
  await expect(numbered(page, '1.1.1')).toHaveAttribute('aria-label', /^Rose Témoin,/)
  await expect(numbered(page, '1.1.2')).toHaveAttribute('aria-label', /^Louis Témoin,.*1870/)
  await expect(page.locator('[data-number="1.1.3.1.2"]')).toHaveCount(0)

  // La génération suivante, d'un bouton sous une carte.
  await page.getByLabel('Générations affichées').click()
  await page.getByRole('option', { name: '2 générations' }).click()
  await expect(page.locator('[data-number]')).toHaveCount(2)
  await page.getByRole('button', { name: 'Afficher la génération suivante' }).click()
  await expect(page.locator('[data-number="1.1.1"]')).toHaveCount(1)

  // Le Sosa 1 est plus bas : l'arbre s'agrandit jusqu'à lui.
  await page.getByRole('button', { name: `Revenir au Sosa 1, ${ROOT}` }).click()
  await expect(panel(page)).toContainText(ROOT)
  await expect(panel(page)).toContainText('Sosa 1')
  await expect(panel(page)).toContainText(/N° 1\.1\.\d\.\d\.\d/)
  await settled(page)
  await expect(page.locator('.tree-card.is-selected')).toBeInViewport()
  await expectNoScroll(page)
  await shoot(page, 'descendance-sosa-1')
  await page.reload()
  await expect(page.getByLabel('Générations affichées')).toContainText('5 générations')
})

test('descendance : d’une personne à l’autre, fiche et retour', async ({ page }) => {
  await openTree(page, 'Lignée')
  // Depuis la fiche de quelqu'un qui a des enfants.
  await tab(page, 'Personnes').click()
  await page.getByRole('main').getByRole('link', { name: /Rose Témoin/ }).click()
  await page.getByRole('link', { name: 'Voir sa descendance' }).click()
  await expect(title(page)).toHaveText('Descendance de Rose Témoin')
  await expect(page.getByTestId('descendant-count')).toHaveText('2 descendants')
  await settled(page)
  await expect(numbered(page, '1.1')).toHaveAttribute('aria-label', /^Émile Modèle,/)
  await numbered(page, '1.2').click()
  await expect(panel(page)).toContainText('N° 1.2')
  await panel(page).getByRole('link', { name: 'Ouvrir la fiche' }).click()
  await page.getByRole('button', { name: 'Retour à la descendance' }).click()
  await expect(title(page)).toHaveText('Descendance de Rose Témoin')

  await page.getByRole('button', { name: /Changer de personne/ }).click()
  await page.getByLabel('Chercher une personne').fill('simone fictif')
  await page.getByRole('button', { name: /Simone Fictif.*Choisir/ }).click()
  await expect(title(page)).toHaveText('Descendance de Simone Fictif')
  await expect(page.getByRole('status').filter({ hasText: 'Aucun enfant connu' })).toBeVisible()
  await page.getByRole('button', { name: `Partir de ${FIRST}` }).click()
  await expect(title(page)).toHaveText(`Descendance de ${FIRST}`)

  // Le filtre ne garde que la lignée de la racine et ses couples.
  await page.keyboard.press('a')
  await expect(page.getByRole('region', { name: 'Filtre actif' })).toBeVisible()
  await page.getByRole('button', { name: 'Tout voir' }).click()
  await settled(page)
  await expect(numbered(page, '1.1.2')).toHaveCount(0)
  await expect(numbered(page, '1.1.3')).toHaveCount(1)
})

test('roue : même ascendance que l’arbre, secteurs à choisir, parents inconnus', async ({ page }) => {
  await openTree(page, 'Roue')
  await tab(page, 'Ascendance').click()
  await page.getByRole('link', { name: 'Roue', exact: true }).click()
  await expect(title(page)).toHaveText(`Roue d’ascendance de ${ROOT}`)
  await expect(page.locator('[data-sosa]')).toHaveCount(29)
  await expect(page.locator('[data-unknown]')).toHaveCount(2)
  await settled(page)
  await expectNoScroll(page)
  // Toute la roue est visible dès l'ouverture.
  const wheel = (await page.locator('.tree-surface > g').boundingBox())!
  expect(wheel.x).toBeGreaterThanOrEqual(0)
  expect(wheel.x + wheel.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await shoot(page, 'roue')
  // Le père à gauche, la mère à droite.
  expect((await sector(page, 2).boundingBox())!.x).toBeLessThan((await sector(page, 3).boundingBox())!.x)

  const box = (await sector(page, 5).locator('.surname').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(panel(page)).toContainText('Sosa 5')
  await expect(panel(page)).toContainText('Grand-mère')
  await expect(page.locator('.wheel-halo')).toHaveCount(1)
  await shoot(page, 'roue-choix')
  await panel(page).getByRole('link', { name: 'Ouvrir la fiche' }).click()
  await page.getByRole('button', { name: 'Retour à la roue' }).click()
  await expect(title(page)).toHaveText(`Roue d’ascendance de ${ROOT}`)
  // L'onglet garde le dessin choisi.
  await tab(page, 'Famille').click()
  await tab(page, 'Ascendance').click()
  await expect(title(page)).toHaveText(`Roue d’ascendance de ${ROOT}`)

  await page.getByLabel('Générations affichées').click()
  await page.getByRole('option', { name: '3 générations' }).click()
  await expect(page.locator('[data-sosa]')).toHaveCount(7)
  await page.getByRole('link', { name: 'Arbre', exact: true }).click()
  await expect(title(page)).toHaveText(`Ascendance de ${ROOT}`)
  await expect(page.getByLabel('Générations affichées')).toContainText('3 générations')
})

test('roue : filtre, couleurs, lien de parenté et gestes', async ({ page }) => {
  await openTree(page, 'Roue gestes')
  await tab(page, 'Ascendance').click()
  await page.getByRole('link', { name: 'Roue', exact: true }).click()
  await settled(page)
  const fill = () => sector(page, 4).locator('.surface').getAttribute('style')
  expect(await fill()).toContain('father-father')
  await page.getByRole('switch', { name: 'Couleurs des branches' }).click()
  await expect.poll(fill).toBeNull()

  await page.keyboard.press('a')
  await page.getByRole('region', { name: 'Filtre actif' }).getByLabel('Côté').click()
  await page.getByRole('option', { name: 'Côté maternel' }).click()
  await expect(page.locator('[data-sosa]')).toHaveCount(16)
  await expect(page.locator('[data-unknown]')).toHaveCount(0)
  await page.keyboard.press('a')

  const start = await settled(page)
  if (test.info().project.name === 'téléphone') {
    const client = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
      client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
    await touch('touchStart', [180, 500], [230, 500])
    await touch('touchMove', [150, 500], [260, 500])
    await touch('touchMove', [120, 500], [290, 500])
    await touch('touchEnd')
  } else {
    await page.mouse.move(640, 450)
    await page.mouse.wheel(0, -400)
  }
  await expect.poll(async () => (await transform(page)).k).toBeGreaterThan(start.k * 1.3)
  await expectNoScroll(page)
  await expect(panel(page)).toHaveCount(0)

  await page.getByRole('button', { name: `Revenir au Sosa 1, ${ROOT}` }).click()
  await settled(page)
  await choose(page, 6)
  await panel(page).getByRole('button', { name: 'Lien avec…' }).click()
  await choose(page, 4)
  await expect(page).toHaveURL(/\/lien\/\d+\/\d+$/)
})

test('les onglets tiennent sur un petit téléphone', async ({ page }) => {
  test.skip(test.info().project.name !== 'téléphone', 'Largeur de téléphone.')
  await openTree(page, 'Onglets')
  await page.setViewportSize({ width: 360, height: 740 })
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBe(0)
  const links = await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link').all()
  expect(links).toHaveLength(6)
  let right = 0
  for (const link of links) {
    const box = (await link.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(right - 0.5)
    right = box.x + box.width
  }
  expect((await page.getByRole('button', { name: 'Ancêtres directs' }).boundingBox())!.x).toBeGreaterThanOrEqual(right - 0.5)
  await shoot(page, 'onglets-360')
})

test('grand arbre : roue de dix générations et longue descendance dans les temps', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  // Une ascendance complète sur dix générations, et un ancêtre aux 3 279 descendants.
  const lines: string[] = []
  const known = 2 ** 10
  const people = 3280
  for (let sosa = 1; sosa < known; sosa++) lines.push(`0 @I${sosa}@ INDI`, `1 NAME Rose${sosa} /Fictif/`, `1 SEX ${sosa % 2 ? 'F' : 'M'}`)
  for (let one = 0; one < people; one++) lines.push(`0 @D${one}@ INDI`, `1 NAME Luc${one} /Modèle/`, '1 SEX M')
  for (let sosa = 1; sosa < known / 2; sosa++) lines.push(`0 @F${sosa}@ FAM`, `1 HUSB @I${2 * sosa}@`, `1 WIFE @I${2 * sosa + 1}@`, `1 CHIL @I${sosa}@`)
  for (let one = 0; 3 * one + 3 < people; one++) lines.push(`0 @G${one}@ FAM`, `1 HUSB @D${one}@`, ...[1, 2, 3].map((rank) => `1 CHIL @D${3 * one + rank}@`))
  const path = join(await mkdtemp(join(tmpdir(), 'genealogie-roue-')), 'grand.ged')
  await writeFile(path, gedcom('7.0', lines.join('\n')))
  await createTree(page, treeName('Grande roue'))
  await page.locator('input[type=file]').setInputFiles(path)
  await expect(counter(page, 'Individus')).toHaveText(/^4.303$/, { timeout: 90_000 })
  await page.getByLabel('Chercher une personne').fill('rose1')
  await page.getByRole('button', { name: /^Rose1 / }).click()
  await expect(page.getByRole('link', { name: 'Ouvrir la fiche' })).toBeVisible()
  await page.evaluate(`localStorage.setItem('genealogie.ascendance.generations', '10'); localStorage.setItem('genealogie.descendance.generations', '8')`)
  const { people: everyone } = (await (await page.request.get(page.url().replace(/\/arbres\/(\d+).*/, '/api/trees/$1/compact'))).json()) as { people: { id: number; given: string }[] }

  const measure = (action: string, isDone: string) => page.evaluate(`new Promise((resolve) => {
    const start = performance.now()
    ;(${action})()
    const look = () => ((${isDone})() ? setTimeout(() => resolve(performance.now() - start)) : requestAnimationFrame(look))
    requestAnimationFrame(look)
  })`) as Promise<number>
  await tab(page, 'Ascendance').click()
  await page.reload()
  await expect(sector(page, 1)).toBeVisible()
  const wheel = await measure(`() => document.querySelector('nav[aria-label="Dessin de l’ascendance"] a[href$="/roue"]').click()`, `() => document.querySelectorAll('.wheel-card[data-sosa]').length === 1023`)
  await shoot(page, 'roue-dix')
  await page.goto(page.url().replace(/roue$/, `personnes/${everyone.find(({ given }) => given === 'Luc0')!.id}`))
  await expect(title(page)).toHaveText('Luc0 Modèle')
  const descent = await measure(`() => document.querySelector('a[href*="/descendance/"]').click()`, `() => document.querySelector('.tree-place')`)
  const whole = await measure(`() => document.querySelector('[aria-label="Tout voir"]').click()`, `() => document.querySelectorAll('.tree-place').length >= ${people}`)
  console.log(`Roue ${Math.round(wheel)} ms, descendance ${Math.round(descent)} ms, vue d’ensemble ${Math.round(whole)} ms`)
  const margin = process.env.CI ? 4 : 1
  expect(wheel).toBeLessThan(300 * margin)
  expect(descent).toBeLessThan(300 * margin)
})
