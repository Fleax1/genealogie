import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { expect, test, type Page } from '@playwright/test'
import { file, witnesses } from '../tests/support/family.ts'
import { chooseFile, counter, createTree, forbidOutsideRequests, onTree, treeName } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const command = (page: Page) => page.getByTestId('command')
const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return
  await page.evaluate('scrollTo(0, 0)')
  await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled', fullPage: true })
}

/** Se branche comme Claude Code, avec l'adresse et le jeton de la commande affichée. */
async function connect(text: string): Promise<Client> {
  const [, address, token] = /(https?:\S+) --header "Authorization: Bearer (\S+)"/.exec(text)!
  const client = new Client({ name: 'essai', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(address!), { requestInit: { headers: { authorization: `Bearer ${token}` } } }))
  return client
}
const ask = async (client: Client, name: string, input: Record<string, unknown> = {}) => {
  const { content } = await client.callTool({ name, arguments: input })
  return JSON.parse((content as { text: string }[])[0]!.text)
}

test('connecter Claude à un arbre, changer ce qu’il lit, puis couper la connexion', async ({ page }) => {
  const name = treeName('Famille Exemple')
  await createTree(page, name)
  await chooseFile(page, file(...witnesses))
  await expect(counter(page, 'Individus')).toHaveText('4')
  await onTree(page, 'Connecter Claude')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Connecter Claude')

  // Les autres essais partagent la même base : seul l'arbre d'où l'on vient est coché.
  const form = page.getByRole('form', { name: 'Avec Claude Code, dans un terminal' })
  await expect(form.getByRole('checkbox', { checked: true })).toHaveCount(1)
  const row = form.getByRole('listitem', { name, exact: true })
  await expect(row.getByRole('checkbox')).toBeChecked()
  await expect(row.getByRole('switch', { name: 'Montrer les personnes vivantes' })).not.toBeChecked()
  const label = `Essai ${test.info().project.name}`
  await form.getByLabel('Nom de la connexion').fill(label)
  await shot(page, 'connexion')
  await expectNoOverflow(page)
  await form.getByRole('button', { name: 'Créer la connexion' }).click()
  await expect(command(page)).toContainText('claude mcp add --transport http')
  await expectNoOverflow(page)
  const text = await command(page).innerText()
  if (process.env.SHOTS) {
    // Même fictif, un jeton n'a rien à faire dans une image.
    await command(page).evaluate((element, shown) => (element.textContent = shown), text.replace(/gen_[\w-]+/, 'gen_…'))
    await shot(page, 'commande')
  }

  const client = await connect(text)
  const { trees } = await ask(client, 'list_trees')
  expect(trees).toMatchObject([{ name, people: 4, showsLivingPeople: false }])
  expect(await ask(client, 'search_people', { treeId: trees[0].treeId, name: 'rose' })).toMatchObject({ total: 1, people: [{ name: 'Rose Modèle' }] })

  // La commande ne revient pas après un rechargement.
  await page.reload()
  const link = page.getByRole('region', { name: 'Connexions ouvertes' }).getByRole('listitem', { name: label, exact: true })
  await expect(link).toContainText('Utilisée le')
  await expect(command(page)).toHaveCount(0)
  await link.getByRole('button', { name: 'Changer les arbres' }).click()
  await page.getByRole('dialog').getByRole('listitem', { name, exact: true }).getByRole('switch').click()
  await shot(page, 'changer')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(link).toContainText('personnes vivantes visibles')
  expect((await ask(client, 'list_trees')).trees).toMatchObject([{ showsLivingPeople: true }])
  await shot(page, 'connexions')
  await expectNoOverflow(page)

  await link.getByRole('button', { name: `Couper ${label}` }).click()
  await page.getByRole('button', { name: 'Couper la connexion' }).click()
  // Tant que la fenêtre est ouverte, elle cache la liste aux recherches par rôle : on attend la réponse du serveur.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(link).toHaveCount(0)
  await expect(ask(client, 'list_trees')).rejects.toThrow()
  await client.close()
})
