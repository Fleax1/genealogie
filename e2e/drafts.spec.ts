import { expect, test, type Page } from '@playwright/test'
import { prepare } from './claude-tree.ts'
import { chooseGenerations, counter, forbidOutsideRequests, inSettings, showAll } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled' })
}
const card = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name: new RegExp(`^${name},`) })
const panel = (page: Page) => page.getByRole('complementary', { name: 'Personne choisie' })
const toggle = (page: Page) => inSettings(page, () => page.getByRole('switch', { name: 'Propositions' }).click())
const expectNoScroll = async (page: Page) =>
  expect(await page.evaluate('[document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]')).toEqual([0, 0])

/** Marc, père de Pierre, puis ses propres parents, un frère de Jean et un décès. */
async function propose({ ask, idOf, sessionId, pierre }: Awaited<ReturnType<typeof prepare>>) {
  const base = { sessionId, reason: 'L’acte de mariage de 1765 nomme les deux époux.', surname: 'Témoin', isDead: true }
  const marc = await ask('propose_person', { ...base, given: 'Marc', sex: 'M', birthDate: 'vers 1740', relation: { kind: 'parent', of: { personId: pierre } } })
  await ask('propose_person', { ...base, given: 'Louise', surname: 'Exemple', sex: 'F', relation: { kind: 'parent', of: { personId: pierre } } })
  await ask('propose_person', { ...base, given: 'Jacques', sex: 'M', birthDate: '1710', relation: { kind: 'parent', of: { proposalId: marc.proposalId } } })
  await ask('propose_person', { ...base, given: 'Zoé', sex: 'F', birthDate: '1805', relation: { kind: 'child', of: { personId: pierre } } })
  await ask('propose_event', { sessionId, reason: 'Registre fictif.', person: { personId: await idOf('jean') }, event: 'DEAT', date: '1870' })
  return idOf('jean')
}

test('les propositions se voient à leur place dans les arbres, se masquent et se valident sur place', async ({ page }) => {
  const claude = await prepare(page)
  const { treeId, pierre } = claude
  const jean = await propose(claude)
  await page.request.patch(`/api/trees/${treeId}`, { data: { rootId: jean } })

  await page.goto(`/arbres/${treeId}/famille/${jean}`)
  const marc = card(page, 'Marc Témoin')
  await expect(marc).toHaveClass(/is-draft/)
  await expect(marc).toHaveAccessibleName(/, proposition/)
  await expect(card(page, 'Louise Exemple')).toHaveClass(/is-draft/)
  await expect(card(page, 'Zoé Témoin')).toHaveClass(/is-draft/)
  await expect(card(page, 'Pierre Témoin')).not.toHaveClass(/is-draft/)
  await expect(page.locator('.tree-lines [data-draft]')).not.toHaveCount(0)
  await expect(card(page, 'Jean Témoin').locator('.draft-badge')).toHaveText(/1/)
  await expectNoScroll(page)
  await shot(page, 'famille')

  // Un seul bouton masque tout, et le réglage reste.
  await toggle(page)
  await expect(marc).toHaveCount(0)
  await expect(page.locator('.tree-lines [data-draft], .draft-badge')).toHaveCount(0)
  await page.reload()
  await expect(card(page, 'Pierre Témoin')).toBeVisible()
  await expect(marc).toHaveCount(0)
  await toggle(page)
  await expect(marc).toBeVisible()

  // L'ascendance, la roue et la descendance.
  await page.goto(`/arbres/${treeId}/ascendance`)
  // Un téléphone n'en montre d'abord que trois.
  await chooseGenerations(page, '4 générations')
  await showAll(page)
  await expect(card(page, 'Jacques Témoin')).toHaveClass(/is-draft/)
  await shot(page, 'ascendance')
  await page.goto(`/arbres/${treeId}/roue`)
  await expect(card(page, 'Jacques Témoin')).toHaveClass(/is-draft/)
  await shot(page, 'roue')
  await page.goto(`/arbres/${treeId}/descendance/${pierre}`)
  await expect(card(page, 'Zoé Témoin')).toHaveAccessibleName(/n° 1\.A/)
  await expect(card(page, 'Jean Témoin')).toHaveAccessibleName(/n° 1\.1/)

  // Une personne proposée n'a pas de fiche : son panneau mène à la proposition.
  await page.goto(`/arbres/${treeId}/famille/${jean}`)
  await marc.click()
  await expect(panel(page)).toContainText('pas encore dans l’arbre')
  await expect(panel(page).getByRole('link')).toHaveCount(0)
  await shot(page, 'panneau')
  await panel(page).getByRole('button', { name: 'Voir la proposition' }).click()
  const dialog = page.getByRole('dialog', { name: 'Propositions' })
  await expect(dialog.getByRole('article', { name: 'Marc Témoin, père de Pierre Témoin' })).toBeVisible()
  await expect(dialog).toContainText('L’acte de mariage de 1765')
  await shot(page, 'proposition')
  await dialog.getByRole('button', { name: 'Valider toute la lignée (2)' }).first().click()
  await expect(dialog).toHaveCount(0)
  await expect(marc).toBeVisible()
  await expect(marc).not.toHaveClass(/is-draft/)
  await expect(card(page, 'Louise Exemple')).toHaveClass(/is-draft/)

  // Refuser depuis l'arbre.
  await card(page, 'Zoé Témoin').click()
  await panel(page).getByRole('button', { name: 'Voir la proposition' }).click()
  await dialog.getByRole('button', { name: 'Refuser' }).click()
  await page.getByRole('dialog', { name: 'Refuser cette proposition ?' }).getByRole('button', { name: 'Refuser' }).click()
  await expect(card(page, 'Zoé Témoin')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.goto(`/arbres/${treeId}`)
  await expect(counter(page, 'Individus')).toHaveText('7')
  await claude.client.close()
})

test('la fiche montre ce que Claude propose, et le lien de parenté le signale', async ({ page }) => {
  const claude = await prepare(page)
  const { treeId, pierre, ask, idOf, sessionId } = claude
  const jean = await propose(claude)
  const luc = await idOf('luc')
  await page.goto(`/arbres/${treeId}/personnes/${pierre}`)
  const notice = page.getByRole('region', { name: 'Propositions' })
  await expect(notice).toContainText('3 propositions en attente')
  const relatives = page.getByRole('region', { name: 'Famille' })
  await expect(relatives.getByRole('button', { name: /Marc Témoin/ })).toContainText('Père, proposition')
  await expect(relatives.getByRole('link', { name: /Jean Témoin/ })).toBeVisible()
  await shot(page, 'fiche')
  await relatives.getByRole('button', { name: /Zoé Témoin/ }).click()
  await expect(page.getByRole('dialog').getByRole('article')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await notice.getByRole('button', { name: 'Masquer les propositions' }).click()
  await expect(relatives.getByText('Marc Témoin')).toHaveCount(0)
  await page.getByRole('button', { name: 'Montrer les propositions' }).click()

  // Un événement proposé se corrige et se valide depuis la fiche.
  await page.goto(`/arbres/${treeId}/personnes/${jean}`)
  await notice.getByRole('button', { name: 'Examiner' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Valider', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('main')).toContainText('1870')

  await ask('propose_link', { sessionId, reason: 'Même foyer.', person: { personId: luc }, relation: { kind: 'child', of: { personId: jean } } })
  await page.goto(`/arbres/${treeId}/lien/${luc}/${pierre}`)
  await expect(page.getByTestId('link-sentence')).toContainText('petit-enfant')
  await expect(page.getByText('passe par une proposition')).toBeVisible()
  await expect(page.getByText('Sans elle : Aucun lien connu')).toBeVisible()
  await shot(page, 'lien')
  await page.getByRole('button', { name: 'Montrer les propositions' }).click()
  await expect(page.getByTestId('link-sentence')).toContainText('Aucun lien connu')
  await claude.client.close()
})
