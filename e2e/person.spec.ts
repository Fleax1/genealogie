import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { family, file, person, tinyPng, witnesses } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'
import { buildZip } from '../tests/support/zip.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const search = async (page: Page, text: string) => {
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click()
  await page.getByLabel('Nom à trouver').fill(text)
}
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)

test('passer d’une fiche à l’autre sans recharger la page', async ({ page }) => {
  await createTree(page, treeName('Fiches'))
  await chooseFile(page, file(
    ...witnesses, '1 NOTE Une union fictive',
    ...person('I5', 'Zoé /Fictif/', '1830'), '1 OCCU meunière', '2 DATE ABT 1855', '0 @F2@ FAM', '1 HUSB @I3@', '1 CHIL @I5@', '0 @F3@ FAM', '1 HUSB @I1@', '1 CHIL @I6@', ...person('I6', 'Louis /Témoin/', '1810'),
  ))
  await page.getByRole('button', { name: /Jean Témoin/ }).click()

  // L'accueil mène à la fiche de la racine.
  const root = page.getByLabel('Individu racine')
  await expect(root.getByRole('link')).toContainText('° 1802')
  await page.evaluate('window.sameDocument = true')
  await root.getByRole('link', { name: 'Jean Témoin' }).click()

  await expect(title(page)).toHaveText('Jean Témoin')
  await expect(page).toHaveTitle(/^Jean Témoin/)
  await expect(page.getByText('Individu racine')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Naissance', exact: true }) }).getByText('12 mars 1802')).toBeVisible()
  const relatives = page.getByRole('region', { name: 'Famille' })
  await expect(relatives.getByRole('link')).toHaveText([/Père.*Pierre Témoin|Parent.*Pierre Témoin/, /Anne Fictif/, /Zoé Fictif/, /Louis Témoin/])
  await expect(relatives.getByRole('link', { name: /Demi-frère.*Louis Témoin/ })).toBeVisible()
  const birth = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Naissance' }) })
  await expect(birth).toContainText('Marraine : Rose Modèle')
  await birth.getByRole('link', { name: 'Rose Modèle' }).click()

  await expect(title(page)).toHaveText('Rose Modèle')
  await expect(page.getByText('Citation dans la fiche de Pierre Témoin et Anne Fictif (témoin, mariage, 1800)')).toBeVisible()
  await expectNoOverflow(page)
  await page.getByRole('button', { name: 'Retour à Jean Témoin' }).click()
  await expect(title(page)).toHaveText('Jean Témoin')
  await relatives.getByRole('link', { name: /Zoé/ }).click()
  await expect(page.getByRole('heading', { name: 'Profession : meunière' })).toBeVisible()
  await expect(page.getByText('Vers 1855')).toBeVisible()
  await relatives.getByRole('link', { name: /Jean/ }).click()
  await relatives.getByRole('link', { name: /Anne/ }).click()
  await expect(page.getByRole('heading', { name: 'Mariage', exact: true })).toBeVisible()
  await expect(page.getByText('Une union fictive')).toBeVisible()
  expect(await page.evaluate('window.sameDocument')).toBe(true)

  await page.reload()
  await expect(title(page)).toHaveText('Anne Fictif')
})

test('la liste des personnes ouvre les fiches et se retrouve au retour', async ({ page }) => {
  await createTree(page, treeName('Liste'))
  const crowd = Array.from({ length: 130 }, (_, rank) => person(`P${rank}`, `Rose /Fictif/`, String(1700 + rank))).flat()
  await chooseFile(page, file(...family, ...crowd))
  await expect(counter(page, 'Individus')).toHaveText('133')

  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Personnes' }).click()
  await expect(title(page)).toHaveText('Personnes')
  const people = page.getByRole('main').getByRole('link')
  await expect(people).toHaveCount(120)
  await expect(people.first()).toContainText('Anne Fictif')
  await page.getByRole('button', { name: /Afficher la suite/ }).click()
  await expect(people).toHaveCount(133)
  await expect(page.getByRole('heading', { name: 'T', exact: true })).toBeVisible()
  await people.last().click()
  await expect(title(page)).toHaveText('Pierre Témoin')
  await page.getByRole('button', { name: 'Retour à la liste' }).click()
  await expect(people).toHaveCount(133)
  await expect(people.last()).toBeInViewport()

  await page.getByLabel('Filtrer la liste').fill('temoing')
  await expect(people).toHaveText([/Jean Témoin/, /Pierre Témoin/])
  await people.first().click()
  await expect(title(page)).toHaveText('Jean Témoin')
  await page.getByRole('region', { name: 'Famille' }).getByRole('link', { name: /Pierre/ }).click()
  await page.getByRole('button', { name: 'Retour à Jean Témoin' }).click()
  await page.getByRole('button', { name: 'Retour à la liste' }).click()
  await expect(page.getByLabel('Filtrer la liste')).toHaveValue('temoing')
  await expect(people).toHaveCount(2)
  await expectNoOverflow(page)

  // Une adresse ouverte directement n'a pas de fiche précédente.
  await people.first().click()
  await expect(title(page)).toHaveText('Jean Témoin')
  const address = page.url()
  await page.goto('about:blank')
  await page.goto(address)
  await expect(title(page)).toHaveText('Jean Témoin')
  await expect(page.getByRole('button', { name: /^Retour/ })).toHaveCount(0)
})

test('les images s’ouvrent en grand, une image absente est signalée', async ({ page }) => {
  await createTree(page, treeName('Images'))
  const gedcom = file(
    ...person('I1', 'Jean /Témoin/', '1802'), '2 SOUR @S1@', '3 PAGE vue 12', '3 OBJE @O1@', '1 DEAT Y', '2 OBJE @O1@', '1 OBJE @O2@',
    '0 @S1@ SOUR', '1 TITL Registre fictif', '1 AUTH Mairie fictive',
    '0 @O1@ OBJE', '1 FILE acte.png', '2 FORM image/png', '2 TITL Acte de naissance', '1 FILE seconde.png', '2 FORM image/png', '2 TITL Seconde page',
    '0 @O2@ OBJE', '1 FILE absente.jpg', '2 FORM image/jpeg', '2 TITL Portrait', '1 FILE abimee.jpg', '2 FORM image/jpeg', '2 TITL Image abîmée', '1 FILE acte.pdf', '2 FORM application/pdf', '2 TITL Dossier',
  )
  await chooseFile(page, buildZip([
    { name: 'gedcom.ged', content: gedcom }, { name: 'acte.png', content: tinyPng }, { name: 'seconde.png', content: tinyPng },
    { name: 'abimee.jpg', content: 'pas une image' }, { name: 'acte.pdf', content: '%PDF-1.4' },
  ]), 'arbre.gdz')
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await page.getByRole('region', { name: /Individu racine/ }).getByRole('link', { name: /Jean Témoin/ }).click()

  await expect(page.getByText('Portrait : absent du fichier importé')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Image abîmée (image illisible)' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Dossier' })).toHaveAttribute('target', '_blank')
  await page.getByText('Registre fictif', { exact: true }).click()
  await expect(page.getByText('Mairie fictive')).toBeVisible()

  await page.getByRole('button', { name: 'Acte de naissance' }).first().click()
  const viewer = page.getByRole('dialog')
  await expect(viewer.getByRole('img', { name: 'Acte de naissance' })).toHaveJSProperty('naturalWidth', 1)
  // L'image est citée deux fois, mais ne compte qu'une fois.
  await expect(viewer.getByText('1 / 2')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(viewer.getByRole('img', { name: 'Seconde page' })).toBeVisible()
  await viewer.getByRole('button', { name: 'Fermer l’image' }).click()
  await expect(viewer).toHaveCount(0)
})

test('rechercher au clavier, avec une orthographe voisine et dans tous les arbres', async ({ page }) => {
  const [first, second] = [treeName('Lefèvre'), treeName('Autre')]
  const surname = `Lefebvre${test.info().project.name === 'ordinateur' ? 'mont' : 'val'}`
  await createTree(page, first)
  await chooseFile(page, file(...person('I1', `Étienne /${surname}/`, '1802'), ...person('I2', 'Anne /Modèle/', '1810')))
  await expect(counter(page, 'Individus')).toHaveText('2')
  await createTree(page, second, 'Orange')
  await chooseFile(page, file(...person('I1', `Zoé /${surname}/`, '1900')))
  await expect(counter(page, 'Individus')).toHaveText('1')

  const options = page.getByRole('option')
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type(surname.replace('Lefebvre', 'LEFEVRE'))
  await expect(options).toHaveText([/Zoé.*orthographe voisine/])
  await page.getByRole('switch', { name: 'Tous les arbres' }).click()
  await expect(options).toHaveCount(2)
  await expect(options.first()).toContainText(first)
  await page.getByLabel('Nom à trouver').press('ArrowDown')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.getByLabel('Nom à trouver').press('ArrowUp')
  await expectNoOverflow(page)
  await page.getByLabel('Nom à trouver').press('Enter')

  await expect(title(page)).toHaveText(`Étienne ${surname}`)
  await expect(page.getByTestId('active-tree')).toHaveText(first)
  await search(page, 'inconnu au bataillon')
  await expect(page.getByText('Personne ne correspond à cette recherche.')).toBeVisible()

  // Une fiche n'existe que dans son arbre : changer d'arbre ouvre l'accueil de l'autre.
  await page.getByRole('button', { name: 'Fermer la recherche' }).click()
  await page.getByTestId('active-tree').click()
  await page.getByRole('menuitemcheckbox', { name: second }).click()
  await expect(title(page)).toHaveText(second)
})

test('une adresse de fiche inconnue le dit', async ({ page }) => {
  await createTree(page, treeName('Inconnue'))
  await chooseFile(page, file(...family))
  await expect(counter(page, 'Individus')).toHaveText('3')
  await page.goto(`${page.url()}/personnes/999999`)
  await expect(title(page)).toHaveText('Cette personne n’est pas dans l’arbre')
})

test('50 000 individus : fiches et recherche dans les temps', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  const path = join(await mkdtemp(join(tmpdir(), 'genealogie-grand-')), 'grand.ged')
  await writeFile(path, generateTree({ individuals: 50_000, seed: 2 }).gedcom)
  await createTree(page, treeName('Rapide'))
  await page.locator('input[type=file]').setInputFiles(path)
  await expect(counter(page, 'Individus')).toHaveText(/^50.000$/, { timeout: 90_000 })
  const home = page.url()
  const { people, families } = (await (await page.request.get(`${home.replace('/arbres/', '/api/trees/')}/compact`)).json()) as {
    people: { id: number }[]
    families: { partners: number[]; children: number[] }[]
  }
  expect(people).toHaveLength(50_000)
  // Avec une racine, chaque fiche calcule aussi son lien avec elle.
  expect((await page.request.patch(home.replace('/arbres/', '/api/trees/'), { data: { rootId: people.at(-1)!.id } })).ok()).toBe(true)
  const parent = families.find(({ children }) => children.length > 2)!.partners[0]!

  // Mesures prises dans la page : du geste à l'image affichée, sans le temps du test lui-même.
  await page.addInitScript(`
    window.until = (isDone) => new Promise((resolve) => {
      const start = performance.now()
      const look = () => (isDone() ? requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - start))) : requestAnimationFrame(look))
      look()
    })
  `)
  await page.goto(`${home}/personnes/${parent}`)
  await expect(title(page)).toBeVisible()
  const firstLoad = (await page.evaluate('performance.now()')) as number

  await expect(page.getByTestId('root-link')).toContainText(/.+/)

  // Les fiches des enfants n'ont jamais été ouvertes.
  await expect(page.getByRole('button', { name: 'Ajouter un événement' })).toBeVisible()
  const sheets: { sheet: number; details: number }[] = []
  for (let turn = 0; turn < 3; turn++) {
    sheets.push(
      (await page.evaluate(`(async () => {
        const before = document.querySelector('h1').textContent + location.pathname
        const link = [...document.querySelectorAll('[aria-labelledby=family-title] a')].filter((one) => /Fils|Fille/.test(one.textContent))[${turn}]
        const target = new URL(link.href).pathname
        const start = performance.now()
        link.click()
        await until(() => location.pathname === target && document.querySelector('h1').textContent + location.pathname !== before)
        const sheet = performance.now() - start
        await until(() => [...document.querySelectorAll('#vie button')].some((one) => one.textContent.includes('Ajouter un événement')))
        return { sheet, details: performance.now() - start }
      })()`)) as { sheet: number; details: number },
    )
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`/${parent}$`))
    await expect(page.getByRole('button', { name: 'Ajouter un événement' })).toBeVisible()
  }

  // La liste complète s'ouvre et se filtre sans gêne, même sur un grand arbre.
  await page.getByRole('link', { name: 'Personnes', exact: true }).click()
  await expect(page.getByText(/^50.000 personnes$/)).toBeVisible()

  await search(page, '')
  const keys = (await page.evaluate(`(async () => {
    const input = document.querySelector('[role=combobox]')
    const times = []
    const text = 'marie temoint'
    for (let length = 1; length <= text.length; length++) {
      const status = document.querySelector('[role=dialog] [role=status]')
      input.value = text.slice(0, length)
      const start = performance.now()
      input.dispatchEvent(new Event('input', { bubbles: true }))
      // Tout le calcul et le rendu se font avant l'image suivante.
      await new Promise((resolve) => setTimeout(resolve))
      status.getBoundingClientRect()
      times.push(performance.now() - start)
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    return times
  })()`)) as number[]
  await expect(page.getByRole('option').first()).toContainText('Témoin')

  const worst = {
    'premier chargement': firstLoad,
    fiche: Math.max(...sheets.map(({ sheet }) => sheet)),
    détails: Math.max(...sheets.map(({ details }) => details)),
    frappe: Math.max(...keys),
  }
  console.log(`Au plus long : ${Object.entries(worst).map(([name, time]) => `${name} ${Math.round(time)} ms`).join(', ')}`)
  // Objectifs du cahier des charges. Les machines partagées de GitHub sont plus lentes et irrégulières.
  const margin = process.env.CI ? 4 : 1
  expect(worst['premier chargement']).toBeLessThan(3000 * margin)
  expect(worst.fiche).toBeLessThan(100 * margin)
  expect(worst.détails).toBeLessThan(300 * margin)
  expect(worst.frappe).toBeLessThan(50 * margin)
})
