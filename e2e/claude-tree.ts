import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { expect, type Page } from '@playwright/test'
import type { ClaudeLink, NewClaudeLink } from '../core/proposals/claude-link.ts'
import type { TreeSummary } from '../core/tree/trees.ts'
import { file, person, witnesses } from '../tests/support/family.ts'
import { buildZip } from '../tests/support/zip.ts'
import { chooseFile, counter, createTree, treeName } from './support.ts'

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
export async function prepare(page: Page) {
  const name = treeName('Famille Exemple')
  await createTree(page, name)
  const content = file(...witnesses, ...person('I8', 'Luc /Exemple/', '1760'), '0 @S1@ SOUR', '1 TITL Mariages de Testigny, 1765', '1 TEXT L’an mil sept cent soixante-cinq, le douzième jour de mai, ont été mariés Marc Témoin et Louise Exemple.', '1 OBJE @O1@', '0 @O1@ OBJE', '1 FILE acte.png', '2 FORM image/png')
  await chooseFile(page, buildZip([{ name: 'gedcom.ged', content }, { name: 'acte.png', content: await drawnAct(page) }]), 'arbre.gdz')
  await expect(counter(page, 'Individus')).toHaveText('5')
  const trees = (await (await page.request.get('/api/trees')).json()) as TreeSummary[]
  const treeId = trees.find((one) => one.name === name)!.id
  const { token } = (await (await page.request.post('/api/claude', { data: { name: 'Portable', trees: [{ treeId }] } })).json()) as NewClaudeLink
  const client = new Client({ name: 'essai', version: '1' })
  // Tous les essais partagent la même application, et ses connexions sont comptées : chacun coupe la sienne en partant.
  const linkId = ((await (await page.request.get('/api/claude')).json()) as ClaudeLink[]).find(({ trees: open }) => open.some((one) => one.treeId === treeId))!.id
  const close = client.close.bind(client)
  client.close = async () => {
    await close()
    await page.request.delete(`/api/claude/${encodeURIComponent(linkId)}`)
  }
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

/** Va droit à une proposition de la file, par la liste. */
export async function openProposal(page: Page, title: string | RegExp) {
  await page.getByRole('button', { name: 'Voir la liste' }).click()
  await page.getByRole('dialog', { name: 'Propositions en attente' }).getByRole('button', { name: title }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
/** « 3 sur 15 » : où l'on en est, et combien il y en a. */
export const expectPosition = (page: Page, text: string) => expect(page.getByRole('status').filter({ hasText: /^\d+ sur \d+$/ })).toHaveText(text)
