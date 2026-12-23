import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { expect, test, type Page } from '@playwright/test'
import type { NewClaudeLink } from '../core/claude-link.ts'
import type { TreeSummary } from '../core/trees.ts'
import { file, person, witnesses } from '../tests/support/family.ts'
import { buildZip } from '../tests/support/zip.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled', fullPage })
}

/** Une page de registre dessinée : fictive, mais lisible sur une capture. */
const drawnAct = async (page: Page) => Buffer.from((await page.evaluate(`(() => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 700 })
  const pen = canvas.getContext('2d')
  pen.fillStyle = '#efe4cb'; pen.fillRect(0, 0, 900, 700)
  pen.fillStyle = '#4a3a28'; pen.font = 'italic 30px serif'
  ;['L’an mil sept cent soixante-cinq,', 'le douzième jour de mai,', 'ont été mariés Marc Témoin', 'et Louise Exemple, de ce lieu,', 'en présence des témoins fictifs.'].forEach((line, rank) => pen.fillText(line, 70, 120 + rank * 90))
  return canvas.toDataURL('image/png').split(',')[1]
})()`)) as string, 'base64')

/** Un arbre fictif, avec Claude branché dessus et une séance ouverte. */
async function prepare(page: Page) {
  const name = treeName('Famille Exemple')
  await createTree(page, name)
  const content = file(...witnesses, ...person('I8', 'Luc /Exemple/', '1760'), '0 @S1@ SOUR', '1 TITL Mariages de Testigny, 1765', '1 TEXT L’an mil sept cent soixante-cinq, le douzième jour de mai, ont été mariés Marc Témoin et Louise Exemple.', '1 OBJE @O1@', '0 @O1@ OBJE', '1 FILE acte.png', '2 FORM image/png')
  await chooseFile(page, buildZip([{ name: 'gedcom.ged', content }, { name: 'acte.png', content: await drawnAct(page) }]), 'arbre.gdz')
  await expect(counter(page, 'Individus')).toHaveText('5')
  const trees = (await (await page.request.get('/api/trees')).json()) as TreeSummary[]
  const treeId = trees.find((one) => one.name === name)!.id
  const { token } = (await (await page.request.post('/api/claude', { data: { name: 'Portable', trees: [{ treeId }] } })).json()) as NewClaudeLink
  const client = new Client({ name: 'essai', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL('/api/mcp', page.url()), { requestInit: { headers: { authorization: `Bearer ${token}` } } }))
  const ask = async (tool: string, input: Record<string, unknown> = {}) => {
    const { content: answer, isError } = await client.callTool({ name: tool, arguments: { treeId, ...input } })
    const { text } = (answer as { text: string }[])[0]!
    if (isError) throw new Error(text)
    return JSON.parse(text)
  }
  const idOf = async (who: string): Promise<number> => (await ask('search_people', { name: who })).people[0].id
  const { sessionId } = await ask('start_session', { title: 'Parents de Pierre Témoin' })
  return { client, ask, idOf, sessionId, treeId, pierre: await idOf('pierre') }
}
const card = (page: Page, title: string) => page.getByRole('article', { name: title, exact: true })

test('lire, corriger, valider et refuser ce que Claude propose', async ({ page }) => {
  const { client, ask, idOf, sessionId, treeId, pierre } = await prepare(page)
  const acts = (await (await page.request.get(`/api/trees/${treeId}/acts`)).json()) as { acts: { id: number }[] }
  const actId = acts.acts[0]!.id
  const base = { sessionId, reason: 'L’acte de mariage de 1765 nomme les deux époux, et leur fils Pierre naît cinq ans plus tard au même endroit.' }
  const father = await ask('propose_person', { ...base, given: 'Marc', surname: 'Témoin', sex: 'M', isDead: true, birthDate: 'vers 1740', birthPlace: 'Testigny', source: { actId, page: 'vue 3', confidence: 'deduced' }, relation: { kind: 'parent', of: { personId: pierre } } })
  await ask('propose_person', { ...base, reason: 'Prénom courant dans la famille, à vérifier.', given: 'Jacques', surname: 'Témoin', sex: 'M', isDead: true, relation: { kind: 'parent', of: { proposalId: father.proposalId } } })
  await ask('propose_event', { ...base, reason: 'Un recensement le cite encore en 1836.', person: { personId: await idOf('jean') }, event: 'OCCU', value: 'meunier', date: '1836' })
  await ask('propose_note', { ...base, reason: 'Un autre Luc vivait au même endroit.', person: { personId: await idOf('luc') }, text: 'Peut-être cousin de Louise.' })
  await ask('summarize_session', { sessionId, summary: 'Registres de Testigny lus de 1760 à 1770. Les parents de Marc restent à prouver : aucun baptême trouvé avant 1745.' })

  await page.goto(`/arbres/${treeId}`)
  await expect(page.getByRole('region', { name: 'Propositions de Claude' })).toContainText('4 propositions attendent ta décision')
  await expect(counter(page, 'Individus')).toHaveText('5')
  await page.getByRole('link', { name: 'Voir les propositions' }).click()
  await expect(page.getByText('Registres de Testigny lus')).toBeVisible()
  const marc = card(page, 'Marc Témoin, père de Pierre Témoin')
  await expect(marc).toContainText('fiche ajoutée')
  await expect(marc).toContainText('Famille : Marc Témoin')
  await expect(marc).not.toContainText('Conjoint :')
  await expect(marc).toContainText('L’acte de mariage de 1765')
  await expect(marc.getByRole('region', { name: 'Images de l’acte' }).getByRole('img')).toBeVisible()
  const jacques = card(page, 'Jacques Témoin, père de Marc Témoin')
  await expect(jacques).toContainText('Hypothèse')
  await expect(jacques.getByRole('button', { name: 'Valider avec celle dont elle dépend' })).toBeVisible()
  await shot(page, 'propositions')
  await expectNoOverflow(page)

  // Corriger, puis valider.
  const job = card(page, 'Profession de Jean Témoin')
  await job.getByRole('button', { name: 'Corriger' }).click()
  const dialog = page.getByRole('dialog', { name: 'Corriger la proposition' })
  await dialog.getByLabel('Métier').fill('meunier à eau')
  await shot(page, 'corriger', false)
  await dialog.getByRole('button', { name: 'Valider' }).click()
  await expect(job).toHaveCount(0)
  await expect(page.getByText('Proposition validée', { exact: true })).toBeVisible()

  // Refuser avec un motif : Claude le relit.
  const note = card(page, 'Note sur Luc Exemple')
  await note.getByRole('button', { name: 'Refuser' }).click()
  await page.getByRole('dialog').getByLabel('Motif').fill('Rien ne le prouve.')
  await shot(page, 'refuser', false)
  await page.getByRole('dialog').getByRole('button', { name: 'Refuser' }).click()
  await expect(note).toHaveCount(0)
  expect(JSON.stringify(await ask('list_proposals'))).toContain('Rien ne le prouve.')

  // Une lignée en une fois.
  await jacques.getByRole('button', { name: 'Valider avec celle dont elle dépend' }).click()
  await expect(page.getByText('Rien à valider')).toBeVisible()
  await page.getByRole('link', { name: 'Déjà tranchées' }).click()
  await expect(page.getByText('Rien ne le prouve.')).toBeVisible()
  await expect(job).toContainText('Validée, corrigée')
  await shot(page, 'tranchees')
  await expectNoOverflow(page)

  await page.goto(`/arbres/${treeId}/historique`)
  await expect(page.getByText('proposé par Claude')).toHaveCount(3)
  await page.getByRole('button', { name: 'Annuler' }).first().click()
  await page.goto(`/arbres/${treeId}/propositions`)
  await expect(page.getByRole('article')).toHaveCount(1)
  await client.close()
})

test('valider au clavier, et relire une proposition périmée', async ({ page }) => {
  test.skip(test.info().project.name === 'téléphone', 'Un téléphone n’a pas de clavier')
  const { client, ask, idOf, sessionId, treeId, pierre } = await prepare(page)
  const base = { sessionId, reason: 'Lu dans un registre fictif.' }
  await ask('propose_event', { ...base, person: { personId: pierre }, event: 'DEAT', date: '1840' })
  await ask('propose_event', { ...base, person: { personId: pierre }, event: 'DEAT', date: '1841' })
  await ask('propose_note', { ...base, person: { personId: await idOf('luc') }, text: 'Une piste.' })
  await page.goto(`/arbres/${treeId}/propositions`)
  await expect(page.getByRole('article')).toHaveCount(3)

  // Les deux décès se contredisent : tout valider d'un coup ne change rien.
  await page.getByRole('button', { name: 'Valider les 3' }).click()
  await page.getByRole('button', { name: 'Tout valider' }).click()
  await expect(page.getByText('une par une', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(3)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('article').first()).toBeFocused()
  await page.keyboard.press('v')
  await expect(page.getByRole('article')).toHaveCount(2)
  const stale = page.getByRole('article').first()
  await expect(stale).toContainText('Périmée')
  await expect(stale.getByRole('button', { name: 'Valider' })).toHaveCount(0)
  await shot(page, 'perimee')
  await expect(stale).toBeFocused()
  await page.keyboard.press('r')
  await expect(page.getByRole('dialog').getByLabel('Motif')).toBeFocused()
  await page.keyboard.type('vu 1840')
  await page.keyboard.press('Control+Enter')
  await expect(page.getByRole('article')).toHaveCount(1)
  await expect(page.getByRole('article')).toBeFocused()
  await page.keyboard.press('c')
  await expect(page.getByRole('dialog')).toContainText('Corriger la proposition')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('v')
  await expect(page.getByText('Rien à valider')).toBeVisible()
  await client.close()
})
