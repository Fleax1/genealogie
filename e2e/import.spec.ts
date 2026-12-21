import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { family, fictionalArchive, file, person } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'

const gedcomFile = (content: string | Uint8Array, name = 'arbre-fictif.ged') => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(content),
})
const chooseFile = (page: Page, content: string | Uint8Array, name?: string) =>
  page.locator('input[type=file]').setInputFiles(gedcomFile(content, name))

/** Noms propres à chaque essai : les tests partagent la même base. */
const treeName = (label: string) => `${label} ${test.info().project.name} ${test.info().testId.slice(-6)}`

async function createTree(page: Page, name: string, color = 'Bleu') {
  await page.goto('/')
  await page.getByRole('button', { name: /^(Créer un arbre|Nouvel arbre)$/ }).click()
  await page.getByLabel('Nom').fill(name)
  await page.getByTitle(color).click()
  await page.getByRole('button', { name: 'Créer l’arbre' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Importer un fichier')
}
const counter = (page: Page, label: string) =>
  page.locator('dl > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) }).locator('dd')

test.beforeEach(({ page, baseURL }) => {
  // Icônes comprises, la page n'appelle jamais un service extérieur.
  const origin = new URL(baseURL ?? '').origin
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http')) expect(url.origin).toBe(origin)
  })
})

test('créer un arbre, importer, choisir la racine, réimporter, supprimer', async ({ page }) => {
  const name = treeName('Témoin')
  await createTree(page, name)
  await chooseFile(page, file(...family))

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  await expect(counter(page, 'Individus')).toHaveText('3')
  await expect(counter(page, 'Familles')).toHaveText('1')
  await expect(page.getByRole('heading', { name: 'Rapport d’import' })).toBeVisible()

  await page.getByLabel('Chercher une personne').fill('temoin jean')
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByLabel('Individu racine')).toContainText('Jean Témoin ° 1802')

  // Le réimport attend une confirmation et garde la racine.
  await page.getByRole('link', { name: 'Remplacer par un nouveau fichier' }).click()
  await chooseFile(page, file(...family, ...person('I4', 'Rose /Témoin/', '1806')))
  await expect(page.getByText('3 personnes retrouvées, 1 nouvelle, 0 disparue.')).toBeVisible()
  await page.getByRole('button', { name: 'Remplacer l’arbre' }).click()
  await expect(counter(page, 'Individus')).toHaveText('4')
  await expect(page.getByLabel('Individu racine')).toContainText('Jean Témoin')

  const overflow = await page.evaluate('document.documentElement.scrollWidth - innerWidth')
  expect(overflow).toBeLessThanOrEqual(0)

  await page.getByRole('button', { name: 'Supprimer' }).click()
  await page.getByRole('button', { name: 'Supprimer l’arbre' }).click()
  await expect(page.getByRole('main').getByText(name)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('main').getByText(name)).toHaveCount(0)
})

test('un doute sur la racine pose la question', async ({ page }) => {
  await createTree(page, treeName('Doute'))
  await chooseFile(page, file(...family))
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await page.getByRole('link', { name: 'Remplacer par un nouveau fichier' }).click()
  await chooseFile(page, file(...person('P1', 'Jean /Témoin/', '1802'), ...person('P2', 'Jean /Témoin/', 'ABT 1803')))

  await expect(page.getByText('Qui est-ce dans le nouveau fichier ?')).toBeVisible()
  const replace = page.getByRole('button', { name: 'Remplacer l’arbre' })
  await expect(replace).toBeDisabled()
  await page.getByRole('radio', { name: /vers 1803/ }).click()
  await replace.click()
  await expect(page.getByLabel('Individu racine')).toContainText('Jean Témoin ° vers 1803')
})

test('un fichier refusé explique pourquoi et laisse réessayer', async ({ page }) => {
  await createTree(page, treeName('Refus'))
  await chooseFile(page, 'ceci n’est pas un arbre', 'liste.txt')
  await expect(page.getByText('liste.txt n’a pas été importé')).toBeVisible()
  await expect(page.getByText(/il ne commence pas par un en-tête HEAD/)).toBeVisible()
  await chooseFile(page, file(...family))
  await expect(counter(page, 'Individus')).toHaveText('3')
})

test('l’arbre actif reste visible et se change depuis chaque écran', async ({ page }) => {
  const [first, second] = [treeName('Un'), treeName('Deux')]
  await createTree(page, first, 'Violet')
  await createTree(page, second, 'Orange')
  await chooseFile(page, fictionalArchive(60, 1).archive, 'arbre.gdz')
  await expect(counter(page, 'Individus')).toHaveText('60')
  const active = page.getByTestId('active-tree')
  await expect(active).toHaveText(second)

  const switchTo = async (name: string) => {
    await active.click()
    await page.getByRole('menuitemcheckbox', { name }).click()
    await expect(active).toHaveText(name)
  }
  await switchTo(first)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(first)
  await page.getByRole('link', { name: 'Importer un fichier' }).click()
  await switchTo(second)
  await expect(page).toHaveURL(/\/import$/)
  await page.getByRole('link', { name: 'Généalogie' }).click()
  await expect(active).toHaveText(second)
  await page.reload()
  await expect(active).toHaveText(second)
})

test('l’import de 50 000 individus ne fige pas l’interface', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  const { gedcom, expected } = generateTree({ individuals: 50_000 })
  // Un vrai fichier : transmis par le test, son contenu figerait la page le temps de le décoder.
  // Chromium ne lit pas un chemin accentué quand le système n'a pas de langue, et outputPath reprend le titre.
  const path = join(await mkdtemp(join(tmpdir(), 'genealogie-grand-')), 'grand.ged')
  await writeFile(path, gedcom)
  await createTree(page, treeName('Grand'))
  // Plus longue attente entre deux images affichées, et entre deux réponses du serveur.
  await page.evaluate(`
    window.longest = { frame: 0, answer: 0 }
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      longest.frame = Math.max(longest.frame, now - last)
      last = now
      requestAnimationFrame(tick)
    }
    tick()
    const ask = async () => {
      const start = performance.now()
      await fetch('/api/health')
      longest.answer = Math.max(longest.answer, performance.now() - start)
      setTimeout(ask, 50)
    }
    ask()
  `)
  await page.locator('input[type=file]').setInputFiles(path)
  await expect(counter(page, 'Individus')).toHaveText(/^50.000$/, { timeout: 90_000 })
  await expect(counter(page, 'Familles')).toHaveText(expected.families.toLocaleString('fr-FR'))
  const longest = (await page.evaluate('window.longest')) as { frame: number; answer: number }
  console.log(`Plus longue attente : ${Math.round(longest.frame)} ms à l’écran, ${Math.round(longest.answer)} ms au serveur`)
  expect(longest.frame).toBeLessThan(1000)
  expect(longest.answer).toBeLessThan(1000)
})
