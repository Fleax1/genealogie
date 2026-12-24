import { expect, test, type Locator, type Page } from '@playwright/test'
import { PRINT_CONTENTS } from '../core/print/print.ts'
import { expectPosition, openProposal, prepare } from './claude-tree.ts'
import { counter, forbidOutsideRequests } from './support.ts'

test.beforeEach(({ page, baseURL }) => forbidOutsideRequests(page, baseURL))

const expectNoOverflow = async (page: Page) =>
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** SHOTS=<dossier> garde des captures. */
const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${test.info().project.name}.png`, animations: 'disabled', fullPage })
}

/** Sur un téléphone, l'acte se lit à la place du texte. */
const showAct = async (one: Locator, isShown = true) => {
  if (test.info().project.name === 'téléphone') await one.getByRole('button', { name: isShown ? 'Acte' : 'Proposition', exact: true }).click()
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
  await expect(page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /^4 ?Propositions/ })).toBeVisible()
  await expect(counter(page, 'Individus')).toHaveText('5')
  await page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Propositions/ }).click()
  await expectPosition(page, '1 sur 4')
  const marc = card(page, 'Marc Témoin, père de Pierre Témoin')
  await expect(marc).toContainText('fiche ajoutée')
  await expect(marc).toContainText('Famille : Marc Témoin')
  await expect(marc).not.toContainText('Conjoint :')
  await expect(marc).toContainText('L’acte de mariage de 1765')
  await shot(page, 'propositions')
  await expectNoOverflow(page)
  await showAct(marc)
  await expect(marc.getByRole('region', { name: 'Images de l’acte' }).getByRole('img')).toBeVisible()
  await shot(page, 'propositions-acte')
  await page.getByRole('button', { name: 'Voir la liste' }).click()
  await expect(page.getByText('Registres de Testigny lus')).toBeVisible()
  await shot(page, 'propositions-liste')
  await page.keyboard.press('Escape')
  const jacques = card(page, 'Jacques Témoin, père de Marc Témoin')
  await openProposal(page, 'Jacques Témoin, père de Marc Témoin')
  await expect(jacques).toContainText('Hypothèse')
  await expect(jacques.getByRole('button', { name: 'Valider avec celle dont elle dépend' })).toBeVisible()

  // Corriger, puis valider.
  const job = card(page, 'Profession de Jean Témoin')
  await openProposal(page, 'Profession de Jean Témoin')
  await job.getByRole('button', { name: 'Corriger' }).click()
  const dialog = page.getByRole('dialog', { name: 'Corriger la proposition' })
  await dialog.getByLabel('Métier').fill('meunier à eau')
  await shot(page, 'corriger', false)
  await dialog.getByRole('button', { name: 'Valider' }).click()
  await expect(job).toHaveCount(0)
  await expect(page.getByText('Proposition validée', { exact: true })).toBeVisible()

  // Refuser avec un motif : Claude le relit.
  const note = card(page, 'Note sur Luc Exemple')
  // La suivante est déjà là.
  await note.getByRole('button', { name: 'Refuser' }).click()
  await page.getByRole('dialog').getByLabel('Motif').fill('Rien ne le prouve.')
  await shot(page, 'refuser', false)
  await page.getByRole('dialog').getByRole('button', { name: 'Refuser' }).click()
  // Tant que la fenêtre est ouverte, la page derrière elle est masquée : seul ce message dit que le refus est enregistré.
  await expect(page.getByText('Proposition refusée', { exact: true })).toBeVisible()
  await expect(note).toHaveCount(0)
  expect(JSON.stringify(await ask('list_proposals'))).toContain('Rien ne le prouve.')

  // Une lignée en une fois.
  await openProposal(page, 'Jacques Témoin, père de Marc Témoin')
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

test('retirer une note que Claude propose d’enlever, puis la remettre', async ({ page }) => {
  const { client, ask, idOf, sessionId, treeId } = await prepare(page)
  const luc = await idOf('luc')
  await ask('propose_note', { sessionId, reason: 'Vu dans un registre fictif.', person: { personId: luc }, text: 'Parti à la ville avant 1790, sans preuve.' })
  await page.goto(`/arbres/${treeId}/propositions`)
  await card(page, 'Note sur Luc Exemple').getByRole('button', { name: 'Valider' }).click()
  await expect(page.getByText('Rien à valider')).toBeVisible()

  const { noteId } = (await ask('get_person', { personId: luc })).notes[0]
  await ask('propose_note_removal', { sessionId, reason: 'L’acte de mariage de 1792 le montre encore au village.', personId: luc, noteId })
  await page.reload()
  const removal = card(page, 'Note sur Luc Exemple, à retirer')
  await expect(removal).toContainText('Parti à la ville avant 1790')
  await expect(removal).toContainText('L’acte de mariage de 1792')
  // Rien à corriger ni à prouver par un acte : le motif suffit.
  await expect(removal).not.toContainText('Hypothèse')
  await expect(removal).not.toContainText('ne cite aucune source')
  await expect(removal.getByRole('button', { name: 'Corriger' })).toHaveCount(0)
  await shot(page, 'retirer-note', false)
  await expectNoOverflow(page)
  await removal.getByRole('button', { name: 'Valider' }).click()
  await expect(page.getByText('Rien à valider')).toBeVisible()
  expect((await ask('get_person', { personId: luc })).notes).toBeUndefined()

  await page.goto(`/arbres/${treeId}/historique`)
  await page.getByRole('button', { name: 'Annuler' }).first().click()
  await expect.poll(async () => (await ask('get_person', { personId: luc })).notes?.length).toBe(1)
  await client.close()
})

test('une proposition tranchée quitte la liste, même si la relecture tarde', async ({ page }) => {
  const { client, ask, idOf, sessionId, treeId, pierre } = await prepare(page)
  const person = { personId: await idOf('luc') }
  const propose = (text: string) => ask('propose_note', { sessionId, reason: 'Lu dans un registre fictif.', person, text })
  for (const text of ['Une.', 'Deux.', 'Trois.', 'Quatre.']) await propose(text)
  await ask('propose_event', { sessionId, reason: 'Lu.', person: { personId: pierre }, event: 'DEAT', date: '1840' })
  await page.goto(`/arbres/${treeId}/propositions`)
  const shown = page.getByRole('article')
  await expectPosition(page, '1 sur 5')
  await expect(shown).toContainText('Une.')
  const accept = page.waitForRequest('**/proposals/accept')
  await page.route('**/proposals?view=pending', (route) => route.abort())

  await shown.getByRole('button', { name: 'Valider' }).click()
  await expect(shown).toContainText('Deux.')
  await expectPosition(page, '2 sur 5')
  await shown.getByRole('button', { name: 'Refuser' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Refuser' }).click()
  await expect(shown).toContainText('Trois.')
  await openProposal(page, 'Décès de Pierre Témoin')
  await shown.getByRole('button', { name: 'Corriger' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Valider' }).click()
  await expect(shown).toContainText('Trois.')
  await expectPosition(page, '4 sur 5')
  // La même demande envoyée une deuxième fois est refusée.
  const again = await accept
  expect((await page.request.post(again.url(), { data: again.postDataJSON() })).status()).toBe(409)
  await page.unroute('**/proposals?view=pending')
  await page.reload()
  await expectPosition(page, '1 sur 2')
  await client.close()
})

test('une seule proposition à l’écran, dans un ordre logique, avec ses boutons toujours visibles', async ({ page }) => {
  const { client, ask, idOf, sessionId, treeId, pierre } = await prepare(page)
  const base = { sessionId, reason: 'Lu dans un registre fictif, avec bien des détails. '.repeat(30) }
  const [luc, jean] = [{ personId: await idOf('luc') }, { personId: await idOf('jean') }]
  const act = await ask('propose_source', { ...base, title: 'Baptême fictif de Pierre', transcription: 'Le trois mai a été baptisé Pierre, fils de Marc Témoin.\n'.repeat(40) })
  await ask('propose_note', { ...base, person: luc, text: 'Une piste.' })
  const source = { proposalId: act.proposalId, confidence: 'proven' }
  await ask('propose_person', { ...base, given: 'Marc', surname: 'Témoin', sex: 'M', isDead: true, source, relation: { kind: 'parent', of: { personId: pierre } } })
  await ask('propose_event', { ...base, person: jean, event: 'OCCU', value: 'meunier', date: '1836' })
  await ask('propose_note', { ...base, person: jean, text: 'Parrain de Pierre.', source })
  await page.goto(`/arbres/${treeId}/propositions`)

  const shown = page.getByRole('article')
  const expectShown = async (title: string, position: string) => {
    await expect(shown).toHaveCount(1)
    await expect(shown).toHaveAccessibleName(title)
    await expectPosition(page, position)
    for (const name of ['Refuser', 'Corriger', 'Passer', 'Valider']) await expect(shown.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate('document.documentElement.scrollHeight - innerHeight')).toBeLessThanOrEqual(0)
  }
  const press = (name: string) => shown.getByRole('button', { name }).click()
  const [first, father, note, job] = ['Source : Baptême fictif de Pierre', 'Marc Témoin, père de Pierre Témoin', 'Note sur Luc Exemple', 'Profession de Jean Témoin'] as const

  // Passer une source passe aussi ce qu'elle prouve. Après la dernière, elle revient.
  await expectShown(first, '1 sur 5')
  await press('Passer')
  await expectShown(note, '4 sur 5')
  await press('Valider')
  await expectShown(job, '5 sur 5')
  await press('Valider')
  await expectShown(first, '3 sur 5')
  await press('Valider')
  await expectShown(father, '4 sur 5')
  await expect(shown.getByRole('button', { name: 'Valider', exact: true })).toBeVisible()
  await shot(page, 'une-par-une')

  // Annuler la dernière décision la ramène, à la fin.
  await page.getByRole('button', { name: 'Annuler' }).last().click()
  await expectPosition(page, '3 sur 5')
  await openProposal(page, first)
  await press('Refuser')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Refuser aussi les 2 qui s’appuient dessus')).toBeChecked()
  await dialog.getByRole('button', { name: 'Refuser' }).click()
  await expect(page.getByText('C’est fini : tout est tranché.')).toBeVisible()
  await client.close()
})

test('lire l’acte que Claude joint avant de le valider', async ({ page }) => {
  const { client, ask, sessionId, treeId, pierre } = await prepare(page)
  const base = { sessionId, reason: 'L’acte nomme le père de Pierre.' }
  const act = await ask('propose_source', { ...base, title: 'Baptême fictif de Pierre', link: 'https://archives.test/vue/3', transcription: 'Le trois mai a été baptisé Pierre, fils de Marc Témoin.' })
  await ask('propose_person', { ...base, given: 'Marc', surname: 'Témoin', sex: 'M', isDead: true, source: { proposalId: act.proposalId, confidence: 'proven' }, relation: { kind: 'parent', of: { personId: pierre } } })
  await page.goto(`/arbres/${treeId}/propositions`)
  const [source, marc] = [card(page, 'Source : Baptême fictif de Pierre'), card(page, 'Marc Témoin, père de Pierre Témoin')]
  await expect(source).toContainText('L’image de l’acte n’est pas jointe.')
  await expect(source.getByRole('link', { name: 'Voir en ligne' })).toHaveAttribute('href', 'https://archives.test/vue/3')
  await expect(source.getByRole('blockquote')).toContainText('fils de Marc Témoin')
  await shot(page, 'sans-image')

  // Claude envoie un PDF, puis l'utilisateur ajoute lui-même une image.
  const { url } = await ask('create_upload_link', { proposalId: act.proposalId })
  const printed = await page.request.post(`/api/trees/${treeId}/print`, { data: { subject: { kind: 'person', personId: pierre }, paper: 'a4', textSize: 'normal', contents: PRINT_CONTENTS } })
  expect((await page.request.put(url, { data: await printed.body(), headers: { 'content-type': 'application/octet-stream' } })).status()).toBe(200)
  await page.reload()
  await showAct(source)
  await expect(source.getByRole('region', { name: 'PDF de l’acte' }).locator('canvas[data-drawn]').first()).toBeVisible()
  const acts = (await (await page.request.get(`/api/trees/${treeId}/acts`)).json()) as { acts: { image: { recordId: number; position: number } }[] }
  const { recordId, position } = acts.acts[0]!.image
  const drawing = await (await page.request.get(`/api/trees/${treeId}/media/${recordId}/${position}`)).body()
  await showAct(source, false)
  await source.getByLabel('Choisir l’image de l’acte').setInputFiles({ name: 'acte.png', mimeType: 'image/png', buffer: drawing })
  // L'acte se lit aussi à côté de la personne qu'il prouve.
  const image = (one: Locator) => one.getByRole('region', { name: 'Images de l’acte' }).getByRole('img')
  await showAct(source)
  await expect(image(source)).toHaveJSProperty('naturalWidth', 900)
  await expect(source).not.toContainText('n’est pas jointe')
  await openProposal(page, 'Marc Témoin, père de Pierre Témoin')
  await showAct(marc)
  await expect(image(marc)).toHaveJSProperty('naturalWidth', 900)
  expect(((await (await page.request.get(`/api/trees/${treeId}/acts`)).json()) as { acts: unknown[] }).acts).toHaveLength(1)
  await shot(page, 'acte-joint')
  await expectNoOverflow(page)

  await marc.getByRole('button', { name: 'Valider avec celle dont elle dépend' }).click()
  await expect(page.getByText('Rien à valider')).toBeVisible()
  await page.goto(`/arbres/${treeId}/actes`)
  await page.getByRole('link', { name: 'Baptême fictif de Pierre' }).first().click()
  await expect(page.getByRole('region', { name: 'Images de l’acte' }).getByRole('img')).toBeVisible()
  // Le PDF se lit aussi sur la page de l'acte, et se redessine quand on l'agrandit.
  const pdf = page.getByRole('region', { name: 'PDF de l’acte' })
  await pdf.scrollIntoViewIfNeeded()
  const sheet = pdf.locator('canvas[data-drawn]').first()
  await expect(sheet).toBeVisible()
  const width = await sheet.evaluate((canvas) => (canvas as unknown as { width: number }).width)
  await pdf.getByRole('button', { name: 'Agrandir' }).click()
  await expect(pdf).toContainText('150 %')
  await expect.poll(() => sheet.evaluate((canvas) => (canvas as unknown as { width: number }).width)).toBeGreaterThan(width * 1.3)
  await shot(page, 'acte-pdf')
  await expectNoOverflow(page)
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
  await expectPosition(page, '1 sur 3')

  // Les deux décès se contredisent : tout valider d'un coup ne change rien.
  await page.getByRole('button', { name: 'Voir la liste' }).click()
  await page.getByRole('button', { name: 'Valider les 3' }).click()
  await page.getByRole('button', { name: 'Tout valider' }).click()
  await expect(page.getByText('une par une', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectPosition(page, '1 sur 3')

  await page.keyboard.press('ArrowRight')
  await expectPosition(page, '2 sur 3')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('article')).toBeFocused()
  await page.keyboard.press('v')
  await expectPosition(page, '2 sur 3')
  const stale = page.getByRole('article').first()
  await expect(stale).toContainText('Périmée')
  await expect(stale.getByRole('button', { name: 'Valider' })).toHaveCount(0)
  await shot(page, 'perimee')
  await expect(stale).toBeFocused()
  await page.keyboard.press('r')
  await expect(page.getByRole('dialog').getByLabel('Motif')).toBeFocused()
  await page.keyboard.type('vu 1840')
  await page.keyboard.press('Control+Enter')
  await expectPosition(page, '3 sur 3')
  await expect(page.getByRole('article')).toBeFocused()
  await page.keyboard.press('c')
  await expect(page.getByRole('dialog')).toContainText('Corriger la proposition')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('v')
  await expect(page.getByText('Rien à valider')).toBeVisible()
  await client.close()
})
