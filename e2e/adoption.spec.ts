import { expect, test, type Page } from '@playwright/test'
import { adoption } from '../tests/support/adoption.ts'
import { file } from '../tests/support/family.ts'
import { prepare } from './claude-tree.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, onSheet, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const dialog = (page: Page) => page.getByRole('dialog')
const family = (page: Page) => page.getByRole('region', { name: 'Famille' })
const card = (page: Page, name: RegExp) => page.locator('.tree-card[role=button]').and(page.getByRole('button', { name }))
const eventItem = (page: Page) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 4, name: /^Adoption/ }) })
const save = (page: Page) => dialog(page).getByRole('button', { name: 'Enregistrer' }).click()
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string, fullPage = false) => {
  if (!process.env.SHOTS) return
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, fullPage, style: '[data-swipe-direction] { visibility: hidden }' })
}

async function openJean(page: Page, kind: Parameters<typeof adoption>[0], label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, file(...adoption(kind)))
  await expect(counter(page, 'Individus')).toHaveText('6')
  await page.getByRole('navigation', { name: 'Écrans de l’arbre' }).getByRole('link', { name: 'Personnes' }).click()
  await page.getByRole('main').getByRole('link', { name: /Jean Naissant/ }).click()
  await expect(title(page)).toHaveText('Jean Naissant')
}

test('saisir un nom d’adoption, puis une adoption par le mari de la mère', async ({ page }) => {
  await openJean(page, 'before', 'Adoption à la main')
  await onSheet(page, 'Modifier le nom')
  await dialog(page).getByRole('button', { name: 'Ajouter un autre nom' }).click()
  const other = dialog(page).getByRole('group', { name: 'Autre nom 1' })
  await other.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Nom d’adoption' }).click()
  await other.getByLabel('Prénoms').fill('Jean')
  await other.getByLabel('Nom de famille').fill('Adoptant')
  await expect(other.getByRole('button', { name: 'En faire le nom principal' })).toBeVisible()
  await expectNoOverflow(page)
  await shot(page, 'noms')
  await save(page)
  await expect(dialog(page)).toHaveCount(0)
  await expect(title(page)).toHaveText('Jean Naissant')
  await expect(page.getByText('Nom d’adoption').first()).toBeVisible()

  await page.getByRole('button', { name: 'Ajouter un proche' }).click()
  await page.getByRole('menuitem', { name: 'Père', exact: true }).click()
  await dialog(page).getByText('Déjà dans l’arbre').click()
  await dialog(page).getByLabel('Chercher une personne').fill('paul')
  await dialog(page).getByRole('button', { name: /Paul Adoptant/ }).click()
  await dialog(page).getByRole('combobox', { name: 'Filiation' }).click()
  await page.getByRole('option', { name: 'Adoption' }).click()
  await shot(page, 'parent')
  await dialog(page).getByRole('button', { name: 'Relier' }).click()
  await expect(dialog(page)).toHaveCount(0)

  await page.getByRole('button', { name: 'Ajouter un événement' }).click()
  await dialog(page).getByRole('combobox').first().click()
  await page.getByRole('option', { name: 'Adoption' }).click()
  await dialog(page).getByRole('button', { name: 'Simple' }).click()
  await dialog(page).getByRole('combobox', { name: 'Qui adopte ?' }).click()
  await page.getByRole('option', { name: /^Paul Adoptant/ }).first().click()
  await save(page)
  await expect(eventItem(page)).toContainText('Adoption (simple)')
  await expect(eventItem(page)).toContainText('Par Paul Adoptant')
  await expect(title(page)).toHaveText('Jean Naissant')
})

test('la fiche et la vue famille disent qui adopte, sans rendre la mère adoptive', async ({ page }) => {
  await openJean(page, 'couple', 'Adoption lue')
  await expect(eventItem(page)).toContainText('Adoption (simple)')
  await expect(eventItem(page)).toContainText('Par Paul Adoptant')
  const parents = family(page).locator('div').filter({ has: page.getByRole('heading', { level: 4, name: 'Parents, par adoption' }) }).last()
  await expect(parents.getByRole('link', { name: /Paul Adoptant/ })).toBeVisible()
  await expect(parents.getByRole('link', { name: /Paul Adoptant/ })).not.toContainText('n’adopte pas')
  await expect(parents.getByRole('link', { name: /Anne Fictif/ })).toHaveCount(0)
  await expectNoOverflow(page)
  await shot(page, 'fiche', true)

  await eventItem(page).getByRole('button', { name: /^Modifier : / }).click()
  await expect(dialog(page).getByRole('combobox', { name: 'Qui adopte ?' })).toHaveText(/Paul Adoptant/)
  await dialog(page).getByRole('button', { name: 'Plénière' }).click()
  await expectNoOverflow(page)
  await shot(page, 'adoption')
  await save(page)
  await expect(eventItem(page)).toContainText('Adoption (plénière)')
  await expect(eventItem(page)).toContainText('Par Paul Adoptant')

  await page.getByRole('link', { name: 'Sa famille' }).click()
  await expect(card(page, /^Paul Adoptant.*par adoption/)).toBeVisible()
  await expect(card(page, /^Anne Fictif/)).toHaveCount(1)
  await expect(card(page, /^Anne Fictif.*adopt/)).toHaveCount(0)
  await expectNoOverflow(page)
  await shot(page, 'famille-jean')
  await card(page, /^Paul Adoptant/).click()
  await page.getByRole('complementary', { name: 'Personne choisie' }).getByRole('button', { name: /centre/i }).click()
  await expect(card(page, /^Jean Naissant.*par adoption/)).toBeVisible()
  await expect(card(page, /^Zoé Adoptant.*par adoption/)).toHaveCount(0)
  await shot(page, 'famille-paul')
})

test('choisir le nom d’adoption comme nom principal, puis annuler', async ({ page }) => {
  await openJean(page, 'couple', 'Nom principal')
  await onSheet(page, 'Modifier le nom')
  await dialog(page).getByRole('button', { name: 'En faire le nom principal' }).click()
  await save(page)
  await expect(title(page)).toHaveText('Jean Adoptant')
  await expect(page.getByText('Nom de naissance').first()).toBeVisible()
  await page.getByRole('button', { name: 'Annuler', exact: true }).first().click()
  await expect(title(page)).toHaveText('Jean Naissant')
})

test('une adoption et un nom proposés par Claude attendent la validation', async ({ page }) => {
  const { client, ask, idOf, sessionId, treeId, pierre } = await prepare(page)
  const own = { sessionId, reason: 'Jugement fictif de Testigny.' }
  await ask('propose_event', { ...own, person: { personId: pierre }, event: 'ADOP', typeName: 'simple', adopters: [{ personId: await idOf('luc') }] })
  await ask('propose_name', { ...own, personId: pierre, surname: 'Exemple', otherNameKind: 'ADOPTION' })
  await client.close()
  await page.goto(`/arbres/${treeId}/propositions`)
  const shown = page.getByRole('article')
  await expect(shown.getByRole('heading', { name: 'Adoption de Pierre Témoin' })).toBeVisible()
  await expect(shown).toContainText('Luc Exemple')
  await expectNoOverflow(page)
  await shot(page, 'proposition-adoption')
  await shown.getByRole('button', { name: 'Valider', exact: true }).click()
  await expect(shown.getByRole('heading', { name: /^Nom d’adoption de Pierre/ })).toBeVisible()
  await shot(page, 'proposition-nom')
  await shown.getByRole('button', { name: 'Valider', exact: true }).click()
  await expect(shown).toHaveCount(0)
})
