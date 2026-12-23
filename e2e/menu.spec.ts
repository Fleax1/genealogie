import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, openScreen, screenLink, screens, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const shoot = async (page: Page, name: string) => {
  if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${name}-${test.info().project.name}.png` })
}
async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, file(...person('I1', 'Jean /Témoin/', '1850'), ...person('I2', 'Rose /Fictif/', '1880'), '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@'))
  await expect(counter(page, 'Individus')).toHaveText('2')
}
const overflow = (page: Page) => page.evaluate('document.documentElement.scrollWidth - innerWidth')

/** Chaque écran du menu, et le titre ou le contenu qui prouve qu'on y est. */
const ADDRESSES = {
  Descendance: /\/descendance/, Carte: /\/carte$/, Statistiques: /\/statistiques/, Propositions: /\/propositions$/, Lacunes: /\/informations-manquantes/, Incohérences: /\/incoherences/, Doublons: /\/doublons$/,
  'Prochains actes': /\/prochains-actes/, 'Actes manquants': /\/actes-manquants/, 'Chercher en ligne': /\/archives-en-ligne/, Énigmes: /\/enigmes$/, Journal: /\/journal/, 'Actes et sources': /\/actes$/,
}

test('tous les écrans de l’arbre s’ouvrent depuis le menu', async ({ page }) => {
  await openTree(page, 'Menu')
  const home = page.url()
  for (const [name, address] of Object.entries(ADDRESSES)) {
    await openScreen(page, name)
    await expect(page).toHaveURL(address)
    // Ces écrans ont leurs boutons de décision à la place du menu du téléphone.
    if (test.info().project.name === 'téléphone' && ['Propositions', 'Incohérences', 'Doublons'].includes(name)) {
      await expect(screens(page)).toHaveCount(0)
      await page.getByRole('link', { name: 'Retour à l’arbre' }).click()
      await expect(page).toHaveURL(home)
      continue
    }
    await expect(await screenLink(page, name)).toHaveAttribute('aria-current', 'page')
    if (name === 'Lacunes') await shoot(page, 'menu-ouvert')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0)
  }
})

test('sur un petit téléphone, le menu tient en bas et reste sous le pouce', async ({ page }) => {
  test.skip(test.info().project.name !== 'téléphone', 'Largeur de téléphone.')
  await openTree(page, 'Petit menu')
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 740 })
    expect(await overflow(page)).toBe(0)
    let right = 0
    const entries = await screens(page).locator('a, button').all()
    expect(entries).toHaveLength(5)
    for (const entry of entries) {
      const box = (await entry.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(right - 0.5)
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.y + box.height).toBeLessThanOrEqual(740)
      // Le nom tient en entier dans sa case.
      expect(await entry.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
      right = box.x + box.width
    }
    expect(right).toBeLessThanOrEqual(width)
    // Une seule rangée en haut.
    expect((await page.getByRole('banner').boundingBox())!.height).toBeLessThanOrEqual(60)
    await expect(page.getByRole('button', { name: 'Ancêtres directs' })).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Rechercher' })).toBeInViewport({ ratio: 1 })
    await shoot(page, `barre-${width}`)
    const last = await screenLink(page, 'Actes et sources')
    await expect(last).toBeInViewport({ ratio: 1 })
    await shoot(page, `menu-${width}`)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0)
  }
  // La barre ne bouge pas quand la page défile.
  await page.mouse.wheel(0, 900)
  await expect(screens(page)).toBeInViewport({ ratio: 1 })
})

test('sur ordinateur et tablette, les onglets tiennent sur une ligne', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Largeurs d’ordinateur.')
  await openTree(page, 'Onglets')
  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await overflow(page)).toBe(0)
    const boxes = await Promise.all((await screens(page).locator('a, button').all()).map(async (entry) => (await entry.boundingBox())!))
    expect(boxes).toHaveLength(8)
    expect(new Set(boxes.map(({ y }) => Math.round(y))).size).toBe(1)
    expect(Math.max(...boxes.map(({ x, width: own }) => x + own))).toBeLessThanOrEqual(width)
    await shoot(page, `onglets-${width}`)
  }
})
