import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type Page } from '@playwright/test'
import { CLAUDE_CALLBACK } from '../core/proposals/claude-authorization.ts'
import { branchArchive, OUTSIDE } from '../tests/support/branch.ts'
import { file, witnesses } from '../tests/support/family.ts'
import { livingArchive, REVEALING } from '../tests/support/living.ts'
import { ONLINE_ENV, ONLINE_URL, signInGuest } from './online.ts'
import { chooseFile, createTree, expectNotOnSheet, expectNotOnTree, onTree, openScreen } from './support.ts'
import { expectPosition, openProposal } from './claude-tree.ts'

// Une seconde instance, réglée comme en ligne. BASE_URL vise une application déjà lancée : sans objet ici.
test.skip(Boolean(process.env.BASE_URL), 'Demande l’instance en mode connexion lancée par Playwright')
test.use({ baseURL: ONLINE_URL })

const root = join(import.meta.dirname, '..')
async function emergencyLink(): Promise<string> {
  const { stdout } = await promisify(execFile)(process.execPath, ['server/auth/emergency-link.ts'], {
    cwd: root,
    env: { ...process.env, ...ONLINE_ENV },
  })
  return /https?:\S+/.exec(stdout)![0]
}
async function signIn(page: Page) {
  await page.goto(await emergencyLink())
  await page.getByRole('button', { name: 'Ouvrir mon compte' }).click()
  await expect(page.getByRole('button', { name: /^(Créer un arbre|Nouvel arbre)$/ })).toBeVisible()
}
const expectNoOverflow = async (page: Page) => expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
/** Vérifie l'écran sur un téléphone étroit. SHOTS=<dossier> garde des images de contrôle. */
async function checkBothSizes(page: Page, name: string) {
  const size = page.viewportSize()!
  for (const [suffix, viewport] of [['ordinateur', size], ['telephone', { width: 360, height: 740 }]] as const) {
    await page.setViewportSize(viewport)
    await expectNoOverflow(page)
    if (!process.env.SHOTS) continue
    await page.evaluate('scrollTo(0, 0)')
    await page.waitForTimeout(600)
    await page.screenshot({ path: join(process.env.SHOTS, `${name}-${suffix}.png`), fullPage: true, animations: 'disabled' })
  }
  await page.setViewportSize(size)
}
/** Sur l'accueil public, un simple lien. Le bouton de Google est sur la page suivante. */
const signInLink = (page: Page) => page.getByRole('link', { name: 'Se connecter', exact: true })
const signInButton = (page: Page) => page.getByRole('button', { name: 'Se connecter avec Google' })

// Un nouveau lien annule le précédent : ces essais se suivent, et sur une seule taille d'écran.
test.describe.configure({ mode: 'serial' })
const onlyOnce = () => test.skip(test.info().project.name !== 'ordinateur', 'Les deux tailles d’écran se gêneraient')

test('sans connexion, seule la page de connexion s’affiche', async ({ page }) => {
  await page.goto('/arbres/1/personnes')
  await expect(signInButton(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rechercher' })).toHaveCount(0)
  const overflow = await page.evaluate('document.documentElement.scrollWidth - innerWidth')
  expect(overflow).toBeLessThanOrEqual(0)
})

test('l’accueil public décrit l’application et mène à la politique de confidentialité, sans donnée d’arbre', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => asked.push(new URL(request.url()).pathname))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Partager avec ses proches' })).toBeVisible()
  await expect(signInLink(page)).toBeVisible()
  await expect(signInButton(page)).toHaveCount(0)
  await checkBothSizes(page, 'accueil-public')
  await page.getByRole('link', { name: 'Politique de confidentialité', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Politique de confidentialité' })).toBeVisible()
  await expect(page).toHaveTitle(/^Politique de confidentialité/)
  await checkBothSizes(page, 'confidentialite')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tes droits' })).toBeVisible()
  expect([...new Set(asked.filter((path) => path.startsWith('/api/')))].toSorted()).toEqual(['/api/contact', '/api/session'])
})

test('la présentation se lit sans JavaScript et sans redirection', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: ONLINE_URL, javaScriptEnabled: false })
  const page = await context.newPage()
  const response = await page.goto('/')
  expect([response?.status(), response?.request().redirectedFrom()]).toEqual([200, null])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Les arbres de la famille, réunis au même endroit')
  await expect(page.getByText('Le propriétaire invite chaque personne')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Politique de confidentialité' })).toHaveAttribute('href', '/confidentialite')
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content', /^Généalogie est une application privée/)
  await context.close()
})

test('le bouton mène chez Google, avec la bonne adresse de retour', async ({ page }) => {
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: 'Page de Google' }))
  await page.goto('/')
  await signInLink(page).click()
  await checkBothSizes(page, 'connexion')
  await signInButton(page).click()
  await page.waitForURL('https://accounts.google.com/**')
  expect(new URL(page.url()).searchParams.get('redirect_uri')).toBe(`${ONLINE_URL}/api/auth/callback/google`)
})

test('un compte refusé reçoit une explication', async ({ page }) => {
  await page.goto('/connexion?error=signup_disabled')
  await expect(page.getByText('Ce compte Google n’a pas accès à cette application.')).toBeVisible()
})

test('le lien de secours ouvre le compte une seule fois, et l’appareil peut être déconnecté à distance', async ({ page, browser }) => {
  onlyOnce()
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await signIn(page)
  await expect(page).toHaveURL(`${ONLINE_URL}/`)
  await page.goto('/connexion')
  await expect(page).toHaveURL(`${ONLINE_URL}/`)
  expect(problems).toEqual([])

  const other = await (await browser.newContext({ baseURL: ONLINE_URL })).newPage()
  const link = await emergencyLink()
  await other.goto(link)
  await other.getByRole('button', { name: 'Ouvrir mon compte' }).click()
  await expect(other.getByRole('link', { name: 'Mon compte' })).toBeVisible()
  await other.goto('about:blank')
  await other.goto(link)
  await other.getByRole('button', { name: 'Ouvrir mon compte' }).click()
  await expect(other.getByText('Ce lien a déjà servi ou a expiré.')).toBeVisible()
  await other.goto('/')
  await expect(other.getByRole('link', { name: 'Mon compte' })).toBeVisible()

  await page.getByRole('link', { name: 'Mon compte' }).click()
  await expect(page.getByRole('main').getByText('proprietaire@example.com').first()).toBeVisible()
  await expect(page.getByText('Cet appareil')).toHaveCount(1)
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 360, height: 740 })
  expect(await page.evaluate('document.documentElement.scrollWidth - innerWidth')).toBeLessThanOrEqual(0)
  await page.setViewportSize(size)
  const disconnect = page.getByRole('button', { name: /^Déconnecter (Chrome|Appareil)/ })
  while ((await disconnect.count()) > 0) {
    const before = await disconnect.count()
    await disconnect.first().click()
    await expect(disconnect).toHaveCount(before - 1)
  }
  // L'autre appareil perd l'accès à sa prochaine demande.
  await other.goto('/')
  await expect(signInLink(other)).toBeVisible()
  await other.context().close()

  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(signInLink(page)).toBeVisible()
})

test('une session fermée pendant l’utilisation ramène à la connexion', async ({ page }) => {
  onlyOnce()
  await signIn(page)
  await page.context().clearCookies()
  await page.getByRole('link', { name: 'Mon compte' }).click()
  await expect(signInButton(page)).toBeVisible()
})

test('partager une seule branche : l’invité ne reçoit rien du reste, et le propriétaire change d’avis', async ({ page, browser }) => {
  onlyOnce()
  test.slow()
  await signIn(page)
  await createTree(page, 'Arbre à branches')
  await chooseFile(page, branchArchive, 'branches.gdz')
  await expect(page.getByText('Rapport d’import')).toBeVisible()
  await page.getByRole('button', { name: /^Choisir/ }).or(page.getByRole('button', { name: 'Octave Témoin' })).first().click()
  await onTree(page, 'Partager')

  await expect(page.getByRole('radio', { name: 'Tout l’arbre' })).toBeChecked()
  await page.getByLabel('Adresse de son compte Google').fill('branche@example.com')
  await page.getByRole('radio', { name: /^Une seule branche/ }).click()
  await expect(page.getByText('Une branche se partage en lecture')).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Modification/ })).toHaveCount(0)
  const field = page.getByTestId('branch')
  const change = field.getByRole('button', { name: 'Changer de personne' })
  if (await change.isVisible()) await change.click()
  await field.getByLabel('Chercher une personne').fill('luc')
  await field.getByRole('button', { name: /Luc Témoin/ }).click()
  await field.getByRole('radio', { name: 'Ses ancêtres', exact: true }).click()
  await expect(field).toContainText('6 personnes dans cette branche')
  await checkBothSizes(page, 'partager-branche')
  await page.getByRole('button', { name: 'Inviter', exact: true }).click()
  const row = page.getByRole('listitem', { name: 'branche@example.com' })
  await expect(row).toContainText('Voit une branche : Luc Témoin, ses ancêtres.')
  await expect(row.getByText('Lecture')).toBeVisible()

  const guest = await (await browser.newContext({ baseURL: ONLINE_URL })).newPage()
  await signInGuest(guest.context(), 'branche@example.com')
  const received: string[] = []
  guest.on('response', async (response) => {
    if (response.url().includes('/api/')) received.push(await response.text().catch(() => ''))
  })
  await guest.goto('/')
  await guest.getByRole('link', { name: /Arbre à branches/ }).click()
  await expect(guest.getByText('Une branche de cet arbre est partagée avec toi.')).toBeVisible()
  await expect(guest.getByText('La branche part de')).toBeVisible()
  await expectNotOnTree(guest, /Voir les actes|Partager|Historique/)
  await checkBothSizes(guest, 'invite-branche')
  const treeUrl = guest.url()
  await guest.getByRole('link', { name: 'Personnes', exact: true }).click()
  await expect(guest.getByText('6 personnes')).toBeVisible()
  await guest.getByRole('link', { name: /Paul Témoin/ }).first().click()
  await expect(guest.getByText('en dehors de la branche partagée')).toBeVisible()
  await checkBothSizes(guest, 'invite-branche-fiche')
  for (const path of ['famille', 'ascendance', 'roue', 'descendance', 'carte', 'statistiques', 'informations-manquantes', 'prochains-actes', 'actes-manquants', 'export', 'imprimer']) {
    await guest.goto(`${treeUrl}/${path}`)
    await expect(guest.getByRole('main')).toBeVisible()
    await expect(guest.getByRole('main')).not.toContainText(OUTSIDE)
  }
  await guest.goto(`${treeUrl}/actes`)
  await expect(guest.getByText('Les actes entiers ne sont pas montrés')).toBeVisible()
  expect(received.join('\n')).toContain('Paul')
  expect(received.join('\n')).not.toMatch(OUTSIDE)

  // Le propriétaire ouvre tout l'arbre.
  await row.getByRole('button', { name: 'Changer ce que voit branche@example.com' }).click()
  const dialog = page.getByRole('dialog', { name: 'Changer ce que voit cette personne' })
  await expect(dialog.getByTestId('branch')).toContainText('Luc Témoin')
  await checkBothSizes(page, 'partager-changer')
  await dialog.getByRole('radio', { name: 'Tout l’arbre' }).click()
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(row).toContainText('Voit tout l’arbre.')
  await guest.goto(treeUrl)
  await expect(guest.getByText('Cet arbre est partagé avec toi.')).toBeVisible()
  await guest.close()
})

test('partager un arbre : l’invité voit ce que le propriétaire a choisi, puis perd l’accès', async ({ page, browser }) => {
  onlyOnce()
  test.slow()
  await signIn(page)
  await createTree(page, 'Arbre à partager')
  await chooseFile(page, livingArchive, 'famille.gdz')
  await expect(page.getByText('Rapport d’import')).toBeVisible()
  await page.getByRole('button', { name: /^Choisir/ }).or(page.getByRole('button', { name: 'Paul Témoin' })).first().click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
  await onTree(page, 'Partager')

  // Par défaut : lecture seule, personnes vivantes visibles.
  await expect(page.getByText('Personne d’autre que toi ne voit cet arbre.')).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Lecture/ })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Afficher les personnes vivantes' })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Autoriser le téléchargement et l’impression' })).toBeChecked()
  await page.getByLabel('Adresse de son compte Google').fill('Cousine@Example.com')
  await page.getByRole('button', { name: 'Inviter', exact: true }).click()
  await expect(page.getByText('L’application n’envoie pas d’e-mail.')).toBeVisible()
  const row = page.getByRole('listitem', { name: 'cousine@example.com' })
  await expect(row.getByText('Pas encore venu')).toBeVisible()
  await checkBothSizes(page, 'partager')

  const guest = await (await browser.newContext({ baseURL: ONLINE_URL })).newPage()
  await signInGuest(guest.context(), 'cousine@example.com')
  await guest.goto('/')
  await expect(guest.getByRole('button', { name: 'Nouvel arbre' })).toHaveCount(0)
  await checkBothSizes(guest, 'invite-accueil')
  await guest.getByRole('link', { name: /Arbre à partager/ }).click()
  await expect(guest.getByText('Cet arbre est partagé avec toi.')).toBeVisible()
  await expect(guest.getByRole('button', { name: 'Changer de racine' })).toHaveCount(0)
  await expectNotOnTree(guest, /Partager|Nom et couleur|Supprimer|Mettre à jour|Historique|Claude/)
  await expect(guest.getByRole('link', { name: /Paul Témoin/ }).first()).toBeVisible()
  await checkBothSizes(guest, 'invite-arbre')
  const treeUrl = guest.url()
  await guest.goto(`${treeUrl}/personnes`)
  await expect(guest.getByRole('link', { name: /Léa Témoin/ })).toBeVisible()
  for (const path of ['/import', '/partage']) {
    await guest.goto(`${treeUrl}${path}`)
    await expect(guest.locator('input')).toHaveCount(0)
  }

  // Le propriétaire masque les personnes vivantes.
  await page.reload()
  await expect(row.getByText('S’est déjà connecté')).toBeVisible()
  const living = row.getByRole('switch', { name: 'Personnes vivantes visibles' })
  await living.click()
  await expect(living).not.toBeChecked()
  const received: string[] = []
  const asked: string[] = []
  guest.on('response', async (response) => {
    asked.push(response.url())
    if (response.url().includes('/api/')) received.push(await response.text().catch(() => ''))
  })
  await guest.goto(treeUrl)
  await expect(guest.getByText('Les informations des personnes vivantes sont masquées.')).toBeVisible()
  await checkBothSizes(guest, 'invite-arbre-masque')
  await guest.getByRole('link', { name: /Paul Témoin/ }).first().click()
  await expect(guest.getByText('Certaines informations ne sont pas montrées')).toBeVisible()
  await guest.goto(treeUrl)
  await onTree(guest, 'Télécharger l’arbre')
  await expect(guest.getByText('les personnes vivantes apparaissent dans le fichier sous le nom')).toBeVisible()
  await guest.getByRole('radio', { name: /^GEDCOM 7/ }).click()
  await guest.getByRole('button', { name: 'Préparer le fichier' }).click()
  await expect(guest.getByTestId('result')).toContainText('5 personnes, 2 familles')
  await checkBothSizes(guest, 'invite-telecharger')
  const waiting = guest.waitForEvent('download')
  await guest.getByRole('link', { name: 'Télécharger', exact: true }).click()
  const copy = readFileSync(await (await waiting).path(), 'utf8')
  expect(copy).toContain('Paul /Témoin/')
  expect(copy).not.toMatch(REVEALING)
  await page.reload()
  await expect(page.getByRole('region', { name: 'Fichiers téléchargés' })).toContainText(/cousine@example\.com.*tout l’arbre en GEDCOM 7, personnes vivantes masquées/)
  await checkBothSizes(page, 'partager-journal')
  const takes = row.getByRole('switch', { name: 'Téléchargement autorisé' })
  await takes.click()
  await expect(takes).not.toBeChecked()
  await guest.goto(treeUrl)
  await expect(guest.getByText('Les informations des personnes vivantes sont masquées.')).toBeVisible()
  await expectNotOnTree(guest, /Télécharger|Imprimer/)
  await guest.goto(`${treeUrl}/export`)
  await expect(guest.getByRole('heading', { name: 'Le téléchargement n’est pas ouvert pour toi' })).toBeVisible()
  await guest.goto(treeUrl)
  await guest.getByRole('link', { name: 'Famille', exact: true }).click()
  await expect(guest.getByRole('button', { name: /^Personne vivante/ })).toBeVisible()
  await checkBothSizes(guest, 'invite-famille-masque')
  for (const [path, name] of [['descendance', 'descendance'], ['roue', 'roue']] as const) {
    await guest.goto(`${treeUrl}/${path}`)
    await expect(guest.getByRole('button', { name: /^Paul Témoin/ }).first()).toBeVisible()
    await expect(guest.getByRole('button', { name: 'Changer de racine' })).toHaveCount(0)
    await checkBothSizes(guest, `invite-${name}-masque`)
  }
  await guest.goto(treeUrl)
  await guest.getByRole('link', { name: 'Personnes', exact: true }).click()
  await expect(guest.getByText('2 personnes')).toBeVisible()
  await guest.getByRole('link', { name: /Paul Témoin/ }).click()
  await guest.getByRole('link', { name: /Personne vivante/ }).click()
  await expect(guest.getByText('Cette personne est présumée vivante.')).toBeVisible()
  await expectNotOnSheet(guest, /Définir comme racine/)
  await checkBothSizes(guest, 'invite-fiche-masquee')
  await openScreen(guest, 'Lacunes')
  await expect(guest.getByRole('table')).toBeVisible()
  await expect(guest.getByRole('table')).not.toContainText('Personne vivante')
  await openScreen(guest, 'Statistiques')
  await expect(guest.getByText('Les personnes vivantes masquées ne sont pas comptées.')).toBeVisible()
  await expect(guest.getByRole('status').filter({ hasText: /^2 personnes$/ })).toBeVisible()
  await guest.getByRole('button', { name: /Personnes au métier connu/ }).click()
  await expect(guest.getByRole('dialog').getByRole('link')).toHaveText([/menuisier.*Paul/])
  await guest.keyboard.press('Escape')
  await checkBothSizes(guest, 'invite-statistiques-masque')
  for (const theme of ['Âges', 'Familles', 'Lieux', 'Noms', 'Calendrier', 'Recherche']) {
    await guest.getByRole('group', { name: 'Thème' }).getByRole('button', { name: theme }).click()
    await expect(guest.getByRole('main')).toContainText('2 personnes')
    await expect(guest.getByRole('main')).not.toContainText('Personne vivante')
  }
  // Le journal de recherche est privé : ni cadre, ni onglet, ni page, ni demande au serveur.
  await expect(guest.getByRole('region', { name: 'Actes trouvés par mois' })).toHaveCount(0)
  await guest.goto(`${treeUrl}/actes-manquants`)
  await expect(guest.getByRole('link', { name: 'Prochains actes' })).toBeVisible()
  await expect(guest.getByRole('link', { name: 'Journal' })).toHaveCount(0)
  await expect(guest.getByRole('button', { name: 'Noter un registre lu' })).toHaveCount(0)
  await checkBothSizes(guest, 'invite-actes-manquants')
  await guest.goto(`${treeUrl}/journal`)
  await expect(guest.getByRole('heading', { name: 'Cet arbre n’existe pas' })).toBeVisible()
  expect(asked.filter((url) => url.includes('/readings'))).toEqual([])
  // Les énigmes non plus.
  await guest.goto(`${treeUrl}/actes-manquants`)
  await expect(guest.getByRole('link', { name: 'Prochains actes' })).toBeVisible()
  await expect(guest.getByRole('link', { name: /énigme/i })).toHaveCount(0)
  for (const path of ['enigmes', 'enigmes/1']) {
    await guest.goto(`${treeUrl}/${path}`)
    await expect(guest.getByRole('heading', { name: 'Cet arbre n’existe pas' })).toBeVisible()
  }
  expect(asked.filter((url) => /\/(cases|citations)/.test(url))).toEqual([])
  expect(received.join('\n')).toContain('Paul')
  expect(received.join('\n')).not.toMatch(REVEALING)

  // Le droit de modification ajoute le choix de la racine.
  await row.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Modification' }).click()
  await expect(row.getByRole('combobox')).toContainText('Modification')
  await guest.goto(treeUrl)
  await expect(guest.getByRole('button', { name: 'Changer de racine' })).toBeVisible()

  await row.getByRole('button', { name: /^Retirer/ }).click()
  await page.getByRole('button', { name: 'Retirer l’accès', exact: true }).click()
  await expect(page.getByText('Personne d’autre que toi ne voit cet arbre.')).toBeVisible()
  await guest.reload()
  await expect(signInButton(guest)).toBeVisible()
  await guest.context().close()
})

test('un proche propose, corrige et retire ; le propriétaire valide et refuse', async ({ page, browser }) => {
  onlyOnce()
  test.setTimeout(120_000)
  await signIn(page)
  await createTree(page, 'Arbre des cousins')
  await chooseFile(page, file(...witnesses, '0 @S1@ SOUR', '1 TITL Mariages de Testigny, 1765'))
  await expect(page.getByText('Choisis la personne dont tu remontes')).toBeVisible()
  const treeUrl = page.url()
  await onTree(page, 'Partager')
  await page.getByLabel('Adresse de son compte Google').fill('cousin@example.com')
  await page.getByRole('radio', { name: /^Contribution/ }).click()
  await checkBothSizes(page, 'partager-contribution')
  await page.getByRole('button', { name: 'Inviter', exact: true }).click()
  await expect(page.getByRole('listitem', { name: 'cousin@example.com' })).toBeVisible()

  const context = await browser.newContext({ baseURL: ONLINE_URL })
  await signInGuest(context, 'cousin@example.com')
  const guest = await context.newPage()
  await guest.goto(treeUrl)
  await expect(guest.getByText('Ils entrent dans l’arbre une fois validés.')).toBeVisible()
  await checkBothSizes(guest, 'contributeur-accueil')

  // Depuis la fiche : un parent, puis le parent de celui-ci, un métier corrigé, une note.
  await guest.getByRole('link', { name: 'Personnes', exact: true }).click()
  await guest.getByRole('link', { name: /Pierre Témoin/ }).first().click()
  const personUrl = guest.url()
  for (const name of ['Ajouter une photo', 'Ajouter des photos', 'Modifier les liens', 'Citer un acte']) await expect(guest.getByRole('button', { name })).toHaveCount(0)
  await expectNotOnSheet(guest, /Historique|Supprimer la fiche|Fusionner|Modifier le nom/)
  await expect(guest.getByRole('button', { name: 'Ajouter', exact: true })).toHaveCount(0)
  const dialog = guest.getByRole('dialog')
  const sent = guest.getByText('Proposition envoyée', { exact: true })
  await guest.getByRole('button', { name: 'Proposer un proche' }).click()
  await guest.getByRole('menuitem', { name: 'Père' }).click()
  await expect(dialog).toContainText('Proposer le père de Pierre Témoin')
  await dialog.getByLabel('Prénoms').fill('Marc')
  await dialog.getByLabel('Comment le sais-tu ?').fill('Il est nommé dans le livret de famille de ma grand-mère.')
  await dialog.getByRole('button', { name: 'Citer un acte de l’arbre' }).click()
  await dialog.getByRole('button', { name: /Mariages de Testigny/ }).click()
  await dialog.getByLabel('Page ou vue').fill('vue 3')
  await checkBothSizes(guest, 'contributeur-proposer-pere')
  await dialog.getByRole('button', { name: 'Proposer', exact: true }).click()
  await expect(sent).toBeVisible()
  await expect(guest.getByRole('button', { name: /Marc Témoin/ })).toContainText('Père, proposition')
  await checkBothSizes(guest, 'contributeur-fiche')

  await guest.getByRole('link', { name: 'Sa famille' }).click()
  await guest.getByRole('button', { name: /^Marc Témoin/ }).click()
  await guest.getByRole('button', { name: 'Proposer un proche' }).click()
  await guest.getByRole('menuitem', { name: 'Père' }).click()
  await dialog.getByLabel('Prénoms').fill('Jacques')
  await dialog.getByRole('button', { name: 'Proposer', exact: true }).click()
  await expect(guest.getByRole('button', { name: /^Jacques Témoin/ })).toBeVisible()
  // La place touchée à côté d'un parent seulement proposé reste celle d'une filiation simple.
  await guest.getByRole('button', { name: 'Proposer la mère de Pierre Témoin' }).click()
  await dialog.getByLabel('Prénoms').fill('Rose')
  await expect(dialog.getByText('Filiation', { exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Proposer', exact: true }).click()
  await expect(guest.getByRole('button', { name: /^Rose/ })).toBeVisible()
  await checkBothSizes(guest, 'contributeur-famille')

  await guest.goto(personUrl)
  await guest.getByRole('button', { name: 'Proposer un événement' }).click()
  await dialog.getByRole('combobox').click()
  await guest.getByRole('option', { name: 'Profession' }).click()
  await dialog.getByLabel('Métier').fill('meunier')
  await dialog.getByRole('button', { name: 'Proposer', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await guest.getByRole('button', { name: 'Proposer une note' }).click()
  await dialog.getByLabel('Note').fill('Il aurait vécu au moulin.')
  await dialog.getByRole('button', { name: 'Proposer', exact: true }).click()
  await expect(dialog).toHaveCount(0)

  // Il relit ses propositions, en corrige une et en retire une.
  await guest.goto(`${treeUrl}/propositions`)
  await expect(guest.getByRole('heading', { level: 1 })).toHaveText('Tes propositions')
  await expect(guest.getByRole('article')).toHaveCount(5)
  await expect(guest.getByRole('button', { name: /^(Valider|Refuser|Corriger)/ })).toHaveCount(0)
  await checkBothSizes(guest, 'contributeur-propositions')
  const own = (title: string) => guest.getByRole('article', { name: title, exact: true })
  await own('Profession de Pierre Témoin').getByRole('button', { name: 'Modifier' }).click()
  await dialog.getByLabel('Métier').fill('meunier à eau')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(own('Profession de Pierre Témoin')).toContainText('meunier à eau')
  await own('Note sur Pierre Témoin').getByRole('button', { name: 'Retirer' }).click()
  await dialog.getByRole('button', { name: 'Retirer' }).click()
  await expect(guest.getByRole('article')).toHaveCount(4)

  // Le propriétaire les trouve dans la file, avec l'adresse de qui les a faites.
  await page.goto(treeUrl)
  await expect(page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /^4 ?Propositions/ })).toBeVisible()
  await page.getByRole('region', { name: 'À faire' }).getByRole('link', { name: /Propositions/ }).click()
  await expect(page.getByText('Propositions de cousin@example.com')).toBeVisible()
  await expectPosition(page, '1 sur 4')
  const card = (title: string) => page.getByRole('article', { name: title, exact: true })
  await openProposal(page, 'Marc Témoin, père de Pierre Témoin')
  await expect(card('Marc Témoin, père de Pierre Témoin')).toContainText('livret de famille')
  await checkBothSizes(page, 'proprietaire-propositions')
  await card('Marc Témoin, père de Pierre Témoin').getByRole('button', { name: 'Valider' }).click()
  await expect(card('Marc Témoin, père de Pierre Témoin')).toHaveCount(0)
  // La mère rejoint la famille que la validation du père vient de créer.
  await openProposal(page, 'Rose, mère de Pierre Témoin')
  await expect(card('Rose, mère de Pierre Témoin')).toContainText('Famille : Marc Témoin')
  await openProposal(page, 'Profession de Pierre Témoin')
  await card('Profession de Pierre Témoin').getByRole('button', { name: 'Refuser' }).click()
  await expect(page.getByRole('dialog')).toContainText('La personne qui l’a proposée le lira.')
  await page.getByRole('dialog').getByLabel('Motif').fill('C’était son frère.')
  await page.getByRole('dialog').getByRole('button', { name: 'Refuser' }).click()
  await expect(card('Profession de Pierre Témoin')).toHaveCount(0)
  await expect(page.getByRole('article')).toBeVisible()
  await page.goto(`${treeUrl}/historique`)
  await expect(page.getByText('proposé par cousin@example.com')).toBeVisible()
  await checkBothSizes(page, 'proprietaire-historique')

  await guest.goto(`${treeUrl}/propositions?vue=tranchees`)
  await expect(own('Profession de Pierre Témoin')).toContainText('C’était son frère.')
  await expect(own('Marc Témoin, père de Pierre Témoin')).toContainText('Validée')
  await checkBothSizes(guest, 'contributeur-tranchees')
  await guest.goto(`${treeUrl}/actes`)
  await guest.getByRole('button', { name: 'Proposer une source' }).click()
  await dialog.getByLabel('Titre').fill('Livret de famille')
  await dialog.getByRole('button', { name: 'Proposer', exact: true }).click()
  await expect(sent.first()).toBeVisible()
  await context.close()
})

test('claude.ai demande l’accès : le propriétaire choisit, accepte, puis coupe', async ({ page }) => {
  onlyOnce()
  // claude.ai n'est jamais appelé : ses pages sont remplacées par une page vide.
  await page.context().route('https://claude.ai/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Claude fictif</title>' }))
  const verifier = randomBytes(32).toString('base64url')
  const query = (redirect = CLAUDE_CALLBACK) => new URLSearchParams({
    response_type: 'code', client_id: 'claude-ai', redirect_uri: redirect, state: 'état', resource: `${ONLINE_URL}/api/mcp`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  }).toString()

  // Sans connexion, la page demande de se connecter, puis revient à la même demande.
  await page.goto(`/claude/autoriser?${query()}`)
  await expect(page.getByText('Claude demande à lire tes arbres.')).toBeVisible()
  let callback = ''
  await page.route('**/api/auth/sign-in/social', (route) => {
    callback = (route.request().postDataJSON() as { callbackURL: string }).callbackURL
    return route.fulfill({ status: 403, json: { error: 'Essai' } })
  })
  await signInButton(page).click()
  await expect(page.getByText('Essai')).toBeVisible()
  expect(new URL(callback, ONLINE_URL).searchParams.get('redirect_uri')).toBe(CLAUDE_CALLBACK)

  await signIn(page)
  await createTree(page, 'Arbre pour Claude')
  await page.goto(`/claude/autoriser?${query('https://ailleurs.example/')}`)
  await expect(page.getByText('Cette demande n’est pas valable')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Autoriser' })).toHaveCount(0)

  // claude.ai ouvre une fenêtre, et la retrouve au retour.
  await page.goto('https://claude.ai/connecteurs')
  const open = async () => {
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate(`void open(${JSON.stringify(`${ONLINE_URL}/claude/autoriser?${query()}`)})`)])
    return popup
  }
  const refused = await open()
  await refused.getByRole('button', { name: 'Refuser' }).click()
  await refused.waitForURL(`${CLAUDE_CALLBACK}?**`)
  expect(new URL(refused.url()).searchParams.get('error')).toBe('access_denied')
  await refused.close()

  const popup = await open()
  const row = popup.getByRole('listitem', { name: 'Arbre pour Claude', exact: true })
  if (!(await row.getByRole('checkbox').isChecked())) await row.getByRole('checkbox').click()
  await expect(row.getByRole('switch', { name: 'Montrer les personnes vivantes' })).not.toBeChecked()
  await checkBothSizes(popup, 'autoriser')
  await popup.getByRole('button', { name: 'Autoriser' }).click()
  await popup.waitForURL(`${CLAUDE_CALLBACK}?**`)
  expect(await popup.evaluate('opener !== null')).toBe(true)
  const { code, state } = Object.fromEntries(new URL(popup.url()).searchParams)
  expect(state).toBe('état')
  await popup.close()

  const answer = await page.request.post('/api/oauth/token', { form: { grant_type: 'authorization_code', code: code!, client_id: 'claude-ai', redirect_uri: CLAUDE_CALLBACK, code_verifier: verifier } })
  const { access_token: token } = (await answer.json()) as { access_token: string }
  const ask = () => page.request.post('/api/mcp', {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' }, data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_trees', arguments: {} } },
  })
  expect(await (await ask()).text()).toContain('Arbre pour Claude')

  await page.goto('/claude')
  await expect(page.getByTestId('address')).toHaveText(`${ONLINE_URL}/api/mcp`)
  const link = page.getByRole('region', { name: 'Connexions ouvertes' }).getByRole('listitem', { name: 'claude.ai', exact: true })
  await expect(link).toContainText('Arbre pour Claude')
  await checkBothSizes(page, 'claude')
  await link.getByRole('button', { name: 'Couper claude.ai' }).click()
  await page.getByRole('button', { name: 'Couper la connexion' }).click()
  await expect(link).toHaveCount(0)
  expect((await ask()).status()).toBe(401)
})

test('mon compte : remplir le contact public', async ({ page }) => {
  onlyOnce()
  await signIn(page)
  await page.goto('/compte')
  await page.getByLabel('Nom').fill('Camille Fictif')
  await page.getByLabel('Adresse de contact').fill('contact@example.com')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText('Contact enregistré').first()).toBeVisible()
  await checkBothSizes(page, 'mon-compte')
  await page.goto('/confidentialite')
  await expect(page.getByRole('link', { name: 'contact@example.com' })).toBeVisible()
})

test('mon compte : autoriser une adresse, puis la retirer', async ({ page }) => {
  onlyOnce()
  await signIn(page)
  await page.goto('/compte')
  await expect(page.getByText('Réglé sur le serveur')).toBeVisible()
  await page.getByLabel('Adresse du compte Google').fill('Second@example.com')
  await page.getByRole('button', { name: 'Autoriser' }).click()
  const withdraw = page.getByRole('button', { name: 'Retirer second@example.com' })
  await expect(withdraw).toBeVisible()
  await checkBothSizes(page, 'comptes-autorises')
  await page.getByLabel('Adresse du compte Google').fill('second@example.com')
  await page.getByRole('button', { name: 'Autoriser' }).click()
  await expect(page.getByText('Cette adresse est déjà autorisée.')).toBeVisible()
  await withdraw.click()
  await page.getByRole('button', { name: 'Retirer ce compte' }).click()
  await expect(withdraw).toHaveCount(0)
})
