import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type Page } from '@playwright/test'
import { livingArchive, REVEALING } from '../tests/support/living.ts'
import { ONLINE_ENV, ONLINE_URL, signInGuest } from './online.ts'
import { chooseFile, createTree } from './support.ts'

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

test('partager un arbre : l’invité voit ce que le propriétaire a choisi, puis perd l’accès', async ({ page, browser }) => {
  onlyOnce()
  test.slow()
  await signIn(page)
  await createTree(page, 'Arbre à partager')
  await chooseFile(page, livingArchive, 'famille.gdz')
  await expect(page.getByText('Rapport d’import')).toBeVisible()
  await page.getByRole('button', { name: /^Choisir/ }).or(page.getByRole('button', { name: 'Paul Témoin' })).first().click()
  await expect(page.getByRole('button', { name: 'Changer de racine' })).toBeVisible()
  await page.getByRole('link', { name: 'Partager' }).click()

  // Par défaut : lecture seule, personnes vivantes visibles.
  await expect(page.getByText('Personne d’autre que toi ne voit cet arbre.')).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Lecture/ })).toBeChecked()
  await expect(page.getByRole('switch', { name: 'Afficher les personnes vivantes' })).toBeChecked()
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
  for (const name of ['Modifier', 'Supprimer', 'Changer de racine']) await expect(guest.getByRole('button', { name })).toHaveCount(0)
  for (const name of ['Partager', 'Remplacer par un nouveau fichier']) await expect(guest.getByRole('link', { name })).toHaveCount(0)
  await expect(guest.getByText('Léa Témoin').first()).toBeVisible()
  await checkBothSizes(guest, 'invite-arbre')
  const treeUrl = guest.url()
  for (const path of ['/import', '/partage']) {
    await guest.goto(`${treeUrl}${path}`)
    await expect(guest.locator('input')).toHaveCount(0)
  }

  // Le propriétaire masque les personnes vivantes.
  await page.reload()
  await expect(row.getByText('S’est déjà connecté')).toBeVisible()
  await row.getByRole('switch').click()
  await expect(row.getByRole('switch')).not.toBeChecked()
  const received: string[] = []
  guest.on('response', async (response) => {
    if (response.url().includes('/api/')) received.push(await response.text().catch(() => ''))
  })
  await guest.goto(treeUrl)
  await expect(guest.getByText('Les informations des personnes vivantes sont masquées.')).toBeVisible()
  await expect(guest.getByText('Certaines informations ne sont pas montrées')).toBeVisible()
  await checkBothSizes(guest, 'invite-arbre-masque')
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
  await guest.goto(treeUrl)
  await guest.getByRole('link', { name: /Personne vivante/ }).click()
  await expect(guest.getByText('Cette personne est présumée vivante.')).toBeVisible()
  await expect(guest.getByRole('button', { name: 'Définir comme racine' })).toHaveCount(0)
  await checkBothSizes(guest, 'invite-fiche-masquee')
  await guest.getByRole('link', { name: 'Lacunes' }).click()
  await expect(guest.getByRole('table')).toBeVisible()
  await expect(guest.getByRole('table')).not.toContainText('Personne vivante')
  await guest.getByRole('link', { name: 'Statistiques' }).click()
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
