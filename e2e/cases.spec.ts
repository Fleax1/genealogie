import { expect, test, type Page } from '@playwright/test'
import { file, person } from '../tests/support/family.ts'
import { generateTree } from '../tests/support/tree.ts'
import { openProposal, prepare } from './claude-tree.ts'
import { chooseFile, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const { SHOTS } = process.env
const shot = async (page: Page, name: string, fullPage = true) => {
  if (!SHOTS) return
  // Les messages de passage cachent la page : ils s'en vont d'eux-mêmes.
  await page.waitForTimeout(6000)
  await page.evaluate('scrollTo(0, 0)')
  await page.screenshot({ path: `${SHOTS}/${name}-${test.info().project.name}.png`, fullPage })
}
const place = (name: string) => `2 PLAC ${name}, France`
/** Rose est marraine de Jean, puis témoin au mariage de ses parents. */
const lineage = file(
  ...person('I1', 'Jean /Témoin/', '12 MAR 1832'), place('Villefictive'), '2 ASSO @I4@', '3 ROLE GODP', '4 PHRASE marraine', '1 SEX M', '1 DEAT', '2 DATE 1890',
  ...person('I2', 'Pierre /Témoin/', 'ABT 1800'), place('Villefictive'), '1 SEX M',
  ...person('I3', 'Anne /Fictif/', '4 MAY 1805'), place('Bourg-Modèle'), '1 SEX F', '1 DEAT', '2 DATE 1870',
  ...person('I4', 'Rose /Témoin/', '1795'), '1 SEX F',
  ...person('I5', 'Marc /Exemple/', '1770'), '1 SEX M',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I1@', '1 MARR', '2 DATE 7 JAN 1830', place('Testigny'), '2 ASSO @I4@', '3 ROLE WITN',
)
const editor = (page: Page) => page.getByRole('dialog')
const saveEditor = async (page: Page) => {
  await editor(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(editor(page)).toHaveCount(0)
}
const hypothesis = (page: Page, name: string) => page.getByRole('list', { name: 'Hypothèses' }).getByRole('article', { name })
const expectNoOverflow = async (page: Page) => expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)

async function openTree(page: Page, label: string) {
  await createTree(page, treeName(label))
  await chooseFile(page, lineage)
  await page.getByRole('button', { name: /Jean Témoin/ }).click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
}

test('résoudre une énigme : hypothèses, indices pour et contre, registres, pause et reprise', async ({ page }) => {
  test.setTimeout(120_000)
  await openTree(page, 'Énigme')
  const home = page.url()

  // Depuis un ancêtre à remonter, la question et la personne sont déjà là.
  const next = page.getByRole('list', { name: 'Prochains actes à trouver' }).locator(':scope > li').filter({ hasText: 'Pierre Témoin' })
  await next.getByRole('link', { name: 'Ouvrir une énigme' }).click()
  await expect(editor(page).getByLabel('Question')).toHaveValue('Qui sont les parents de Pierre Témoin ?')
  await expect(editor(page).getByRole('list', { name: 'Personnes concernées' })).toContainText('Pierre Témoin')
  await editor(page).getByLabel('Où j’en suis').fill('Naissances lues jusqu’en 1799. Reprendre en 1800.')
  await saveEditor(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Qui sont les parents de Pierre Témoin ?')

  await page.getByRole('button', { name: 'Ajouter une hypothèse' }).click()
  await editor(page).getByRole('button', { name: 'Enregistrer' }).click()
  await expect(editor(page)).toContainText('Écris l’hypothèse, ou choisis une personne de l’arbre.')
  await editor(page).getByRole('textbox', { name: 'Hypothèse' }).fill('Fils de Marc Exemple, sous le nom de sa mère')
  await editor(page).getByRole('combobox', { name: 'Ajouter : Personne désignée' }).fill('marc')
  await page.getByRole('option', { name: /Marc Exemple/ }).click()
  await saveEditor(page)
  await page.getByRole('button', { name: 'Ajouter une hypothèse' }).click()
  await editor(page).getByRole('textbox', { name: 'Hypothèse' }).fill('Enfant trouvé à Villefictive')
  await saveEditor(page)

  const [marc, foundling] = [hypothesis(page, 'Fils de Marc Exemple'), hypothesis(page, 'Enfant trouvé')]
  await marc.getByRole('button', { name: 'Ajouter un indice pour' }).click()
  await editor(page).getByLabel('Ce que dit l’indice').fill('Marc est dit « père » dans un acte de 1830.')
  await editor(page).getByRole('group', { name: 'Enfant trouvé à Villefictive' }).getByRole('button', { name: 'Contre' }).click()
  await editor(page).getByLabel('Où tu l’as lu').fill('Mariages 1830, vue 12')
  await saveEditor(page)
  // Un même indice appuie une hypothèse et contredit l'autre.
  await expect(marc.getByRole('region', { name: 'Pour' })).toContainText(/Marc est dit « père ».*Mariages 1830, vue 12/s)
  await expect(foundling.getByRole('region', { name: 'Contre' })).toContainText('Marc est dit « père »')

  await page.getByRole('button', { name: 'Ajouter un indice', exact: true }).click()
  await editor(page).getByLabel('Ce que dit l’indice').fill('Un Témoin vivait déjà à Testigny en 1795.')
  await saveEditor(page)
  await expect(page.getByRole('list', { name: 'Indices à classer' })).toContainText('Un Témoin vivait déjà')
  await foundling.getByRole('button', { name: 'Écarter' }).click()
  await expect(foundling).toContainText('Écartée')

  await page.getByRole('button', { name: 'Noter un registre', exact: true }).click()
  await editor(page).getByRole('checkbox', { name: 'Naissances' }).check()
  await editor(page).getByRole('combobox', { name: 'Commune' }).fill('Villefictive, France')
  await editor(page).getByRole('textbox', { name: 'Années lues : de' }).fill('1795')
  await editor(page).getByRole('textbox', { name: 'Années lues : à' }).fill('1799')
  await saveEditor(page)
  await expect(page.getByRole('list', { name: 'Registres déjà vus' })).toContainText('Villefictive, France')

  // Marraine puis témoin, et du même nom : une piste.
  const witness = page.getByRole('list', { name: 'Témoins et parrains qui reviennent' })
  await expect(witness).toContainText(/Rose Témoin.*Même nom de famille/s)
  await expect(witness).toContainText('7 janvier 1830')
  await expect(page.getByRole('list', { name: 'Proches dont un acte reste à trouver' })).toContainText('Anne Fictif')
  await expectNoOverflow(page)
  await shot(page, 'enigme')

  await page.getByRole('button', { name: 'Mettre en pause' }).click()
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('main')).toContainText('En pause')
  await expect(page.getByRole('main')).toContainText('Reprendre en 1800.')
  await page.getByRole('link', { name: 'Toutes les énigmes' }).click()
  await expect(page.getByRole('list', { name: 'Énigmes' })).toContainText(/En pause.*2 hypothèses, 2 indices/s)
  await expectNoOverflow(page)
  await shot(page, 'enigmes')

  // La même personne retrouve son énigme, au lieu d'en ouvrir une autre.
  await page.goto(home)
  await next.getByRole('link', { name: 'Ouvrir une énigme' }).click()
  await page.getByRole('link', { name: 'Qui sont les parents de Pierre Témoin ?' }).click()
  await page.getByRole('button', { name: 'Reprendre' }).click()
  await marc.getByRole('button', { name: 'Retenir' }).click()
  await expect(marc).toContainText('Retenue')
  await page.getByRole('button', { name: 'Marquer résolue' }).click()
  await expect(page.getByRole('main')).toContainText('Résolue')

  await page.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await editor(page).getByRole('button', { name: 'Supprimer l’énigme' }).click()
  await expect(page.getByRole('heading', { name: 'Aucune énigme pour l’instant' })).toBeVisible()
})

test('deux fenêtres : la version la plus récente n’est pas écrasée', async ({ page }) => {
  await openTree(page, 'Énigme à deux')
  await page.getByRole('link', { name: 'Énigmes' }).click()
  await page.getByRole('button', { name: 'Nouvelle énigme' }).click()
  await editor(page).getByLabel('Question').fill('D’où vient cette famille ?')
  await saveEditor(page)
  await expect(page.getByRole('main')).toContainText('Ajoute les personnes concernées')
  const other = await page.context().newPage()
  await other.goto(page.url())
  await other.getByRole('button', { name: 'Ajouter une hypothèse' }).click()
  await editor(other).getByRole('textbox', { name: 'Hypothèse' }).fill('De Testigny')
  await saveEditor(other)

  await page.getByRole('button', { name: 'Mettre en pause' }).click()
  await expect(hypothesis(page, 'De Testigny')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reprendre' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Mettre en pause' }).click()
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible()
  await expect(hypothesis(page, 'De Testigny')).toBeVisible()
  await other.close()
})

test('Claude propose une hypothèse et un indice, validés comme le reste', async ({ page }) => {
  test.setTimeout(120_000)
  const { client, ask, sessionId, treeId, pierre } = await prepare(page)
  const input = { question: 'Qui sont les parents de Pierre Témoin ?', state: 'open', note: '', personIds: [pierre], hypotheses: [], clues: [] }
  const { id } = (await (await page.request.post(`/api/trees/${treeId}/cases`, { data: input })).json()) as { id: number }
  const { proposalId } = await ask('propose_hypothesis', { sessionId, caseId: id, text: 'Fils de Luc Exemple, laboureur', confidence: 'hypothesis', reason: 'Même village, âges compatibles.' })
  await ask('propose_clue', { sessionId, caseId: id, text: 'Luc Exemple signe au mariage de 1765.', reference: 'Mariages 1765, vue 3', weights: [{ proposalId, side: 'for' }], confidence: 'proven', reason: 'Lu dans l’acte.' })
  await client.close()

  await page.goto(`/arbres/${treeId}/propositions`)
  // L'hypothèse se lit d'abord, puis l'indice qui la soutient.
  await expect(page.getByRole('article', { name: /^Hypothèse : Fils de Luc/ })).toBeVisible()
  await openProposal(page, /^Indice : Luc Exemple signe/)
  const card = page.getByRole('article').filter({ hasText: 'Luc Exemple signe' })
  await expect(card).toContainText('Énigme : Qui sont les parents de Pierre Témoin ?')
  await expect(card).toContainText(/Pour.*Fils de Luc Exemple/s)
  await expect(card).toContainText('Lu dans : Mariages 1765, vue 3')
  await expectNoOverflow(page)
  await shot(page, 'pistes-de-claude')

  // L'indice entre avec l'hypothèse dont il dépend.
  await card.getByRole('button', { name: /^Valider/ }).click()
  await expect(page.getByText('2 propositions validées', { exact: true })).toBeVisible()
  await expect(page.getByText('Rien à valider')).toBeVisible()
  await page.goto(`/arbres/${treeId}/enigmes/${id}`)
  const found = hypothesis(page, 'Fils de Luc Exemple')
  await expect(found).toContainText('Proposée par Claude')
  await expect(found.getByRole('region', { name: 'Pour' })).toContainText('Luc Exemple signe au mariage de 1765.')
})

test('50 000 individus : une énigme s’ouvre dans les temps', async ({ page }) => {
  test.skip(test.info().project.name !== 'ordinateur', 'Mesure faite une fois.')
  test.setTimeout(120_000)
  await createTree(page, treeName('Grand arbre énigmes'))
  await chooseFile(page, generateTree({ individuals: 50_000 }).gedcom)
  await expect(page.getByText('Rapport d’import')).toBeVisible({ timeout: 90_000 })
  const screens = page.getByRole('navigation', { name: 'Écrans de l’arbre' })
  await screens.getByRole('link', { name: 'Personnes' }).click()
  await expect(page.getByText(/^50.000 personnes$/)).toBeVisible()
  await page.getByRole('main').locator('a[href*="/personnes/"]').first().click()
  await page.getByRole('link', { name: 'Énigme', exact: true }).click()
  await editor(page).getByLabel('Question').fill('D’où vient cette personne ?')
  const start = Date.now()
  await saveEditor(page)
  await expect(page.getByRole('heading', { name: 'Proches dont un acte reste à trouver' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Témoins et parrains qui reviennent' }).or(page.getByText('Personne n’est cité deux fois autour d’eux.'))).toBeVisible({ timeout: 60_000 })
  const opened = Date.now() - start
  console.log(`énigme, 50 000 individus : ouverture ${opened} ms`)
  expect(opened).toBeLessThan(3000 * (process.env.CI ? 4 : 1))
})
