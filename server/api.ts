import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { CONTACT_NAME_MAX, type AccountInfo, type SessionInfo } from '../core/account.ts'
import { readAuthorization } from '../core/claude-authorization.ts'
import { MAX_CLAUDE_LINKS, readClaudeTrees, readLinkName, type NewClaudeLink } from '../core/claude-link.ts'
import { readActEdit } from '../core/act-entry.ts'
import { readCase } from '../core/cases.ts'
import { readException, readLimits } from '../core/checks.ts'
import { readPair } from '../core/duplicates.ts'
import { readCopyInput, type CopyPreview } from '../core/copy-people.ts'
import { EditError, isFields, isRank, readEdit, readLine, readText } from '../core/edit.ts'
import { isPosition } from '../core/gazetteer.ts'
import { readReading } from '../core/journal.ts'
import { readMerge } from '../core/merge-people.ts'
import { isMissingField } from '../core/missing.ts'
import { readCrop, readPhotoEdit, typeOfFile } from '../core/photos.ts'
import { MAX_PENDING, readProposal, REFUSAL_MAX, type SentProposal } from '../core/proposals.ts'
import { readBranch, readShareBranch } from '../core/branch.ts'
import { isWholeTree, PrintError, readPrintRequest, type PrintSubject } from '../core/print.ts'
import { isExportFormat } from '../core/gedcom/export.ts'
import { readNewPerson, readRelativeEdit } from '../core/relatives.ts'
import { readLinkChange } from '../core/same-person.ts'
import { canEdit, canModify, canPropose, isOwner, isShareRole, readEmail, seesActs, seesProposals, type ShareInput, type TreeAccess } from '../core/sharing.ts'
import {
  isTreeColor,
  isTreeStatus,
  readTreeName,
  type EditAnswer,
  MERGE_KINDS,
  type ImportAnswers,
  type ImportChoices,
  type TreeSummary,
} from '../core/trees.ts'
import { AUTH_ROUTES, type Auth } from './auth/auth.ts'
import type { BackupService } from './backup/service.ts'
import { ClaudeAuthorizations, hashToken, newToken, registerClient } from './claude/authorization.ts'
import { download as downloadFile, type Download } from './claude/download.ts'
import { ClaudeFiles } from './claude/files.ts'
import { createClaudeDoor } from './claude/link.ts'
import { isLoopback } from './config.ts'
import { whenFree, type AppDatabase } from './db/database.ts'
import type { ExportJobs } from './exports/jobs.ts'
import { ImportConflict, type ImportJobs } from './imports/jobs.ts'
import { openAllTrees, openTree, type TreeScope } from './trees/access.ts'
import { PrinterBusy, type Printer } from './pdf/printer.ts'
import { dataPaths, displayedType, MEDIA_FOLDER, tidyTreeFiles } from './files.ts'
import { checkActFile, keepCopies, keepPhotos, MAX_ACT_SIZE, MAX_PHOTO_SIZE, PhotoError } from './photo-files.ts'
import { readAct, readActs } from './trees/acts.ts'
import { readHistory } from './trees/history.ts'
import { readCopy } from './trees/copies.ts'
import { readMergePreview } from './trees/merges.ts'
import { readLinks } from './trees/person-links.ts'
import { countPending, readDrafts, readProposalFile, readProposals } from './trees/proposals.ts'
import { readCompactTree, readMediaFile, readPersonDetails, readPortraitFile } from './trees/person-queries.ts'
import { hasOwnSpace, isAdmin, readAccount, readAuthorizedAccounts, readCases, readChecks, readCitations, readClaudeLinks, readContact, readDistinct, readDownloads, readJournal, readReport, readShares, readTree, readVersion } from './trees/queries.ts'
import { Shields } from './trees/shields.ts'
import { TreeSearch } from './trees/search.ts'
import {
  acceptProposals,
  addFirstPerson,
  addPhoto,
  attachToProposal,
  authorizeAccount,
  changeClaudeLink,
  changeShare,
  claudeLinkObstacle,
  contribute,
  createClaudeLink,
  createTree,
  deleteCase,
  deleteGuest,
  deleteReading,
  deleteTree,
  editActs,
  editPhotos,
  editRecord,
  editRelatives,
  inviteGuest,
  linkPeople,
  markCheck,
  markDistinct,
  markField,
  mergeRecords,
  openCase,
  placeOnMap,
  recordDownload,
  refuseProposals,
  removeShare,
  reopenProposal,
  revokeClaudeLink,
  revokeSessions,
  saveCase,
  saveCheckLimits,
  saveContact,
  saveReading,
  copyPeople,
  undoChange,
  updateTree,
  withdrawAccount,
  withdrawProposals,
  type EditOutcome,
  type TreeChange,
} from './trees/writer.ts'

export interface ApiOptions {
  db: AppDatabase
  dataDir: string
  jobs: ImportJobs
  exports: ExportJobs
  printer: Printer
  login: Login
  backups?: BackupService | undefined
  /** Remplacé dans les tests, qui ne sortent pas sur Internet. */
  download?: Download | undefined
}

/** « local » : le propriétaire est toujours connecté, mais seul son ordinateur est servi. */
export type Login = { mode: 'local'; owner: string } | { mode: 'google'; auth: Auth; publicUrl: string }

/** Un intermédiaire signale qu'il relaie la demande d'une autre machine. */
const PROXY_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip']

const FILE_NAME_MAX = 200
const QUERY_MAX = 200
/** Images envoyées avec un acte, en une fois. */
const MAX_ACT_IMAGES = 6
/** Une demande de jeton ou d'enregistrement tient largement dans cette taille. */
const MAX_OAUTH_BODY = 16 * 1024

/** Ce qu'un invité peut demander dans un arbre partagé, selon son droit. */
const GUEST_ROUTES: readonly [method: string, path: RegExp, isAllowed: (access: TreeAccess) => boolean][] = [
  ['GET', /^$/, () => true],
  ['GET', /^\/compact$/, () => true],
  ['GET', /^\/people\/\d+$/, () => true],
  ['GET', /^\/media\/\d+\/\d+$/, () => true],
  ['GET', /^\/people\/\d+\/portrait$/, () => true],
  // Seulement les liens entre deux fiches que l'invité voit : server/trees/person-links.ts.
  ['GET', /^\/links$/, () => true],
  ['GET', /^\/export(\/[\w-]+)?$/, ({ canDownload }) => canDownload],
  ['POST', /^\/export$/, ({ canDownload }) => canDownload],
  ['POST', /^\/print$/, ({ canDownload }) => canDownload],
  ['PATCH', /^$/, canEdit],
  ['PUT', /^\/people\/\d+\/exemptions\/\w+$/, canEdit],
  ['DELETE', /^\/people\/\d+\/exemptions\/\w+$/, canEdit],
  ['POST', /^\/exemptions$/, canEdit],
  ['PUT', /^\/places$/, canEdit],
  ['POST', /^\/records\/\d+\/edits$/, canModify],
  ['POST', /^\/relatives$/, canModify],
  ['GET', /^\/acts(\/\d+)?$/, seesActs],
  ['POST', /^\/acts$/, canModify],
  ['POST', /^\/people\/\d+\/(photos|photo-edits|portrait)$/, canModify],
  ['GET', /^\/checks$/, canModify],
  ['POST', /^\/checks$/, canModify],
  ['PUT', /^\/checks\/limits$/, canModify],
  ['GET', /^\/duplicates$/, canModify],
  ['POST', /^\/duplicates$/, canModify],
  ['GET', /^\/merges\/\d+\/\d+$/, canModify],
  ['POST', /^\/merges$/, canModify],
  ['GET', /^\/changes$/, canModify],
  ['POST', /^\/changes\/\d+\/undo$/, canModify],
  ['GET', /^\/proposals$/, seesProposals],
  ['GET', /^\/drafts$/, seesProposals],
  ['GET', /^\/proposals\/\d+\/files\/\d+$/, seesProposals],
  ['POST', /^\/proposals\/\d+\/files$/, canModify],
  ['POST', /^\/proposals$/, canPropose],
  ['POST', /^\/proposals\/withdraw$/, canPropose],
  ['POST', /^\/proposals\/(accept|refuse|\d+\/reopen)$/, canModify],
]

const CLAUDE_ORIGIN = 'https://claude.ai'
const CLAUDE_ROUTES = /^(\/api)?\/(mcp|oauth\/(token|register))$/

/** Points de la comparaison envoyés en une fois. */
const MERGE_PAGE = 50

const readId = (text: string): number | undefined => (/^\d{1,15}$/.test(text) ? Number(text) : undefined)

/** Nom d'origine, sans son dossier, pour l'en-tête Content-Disposition. */
const encodeFileName = (path: string) =>
  encodeURIComponent((path.split(/[\\/]/).at(-1) ?? 'fichier').toWellFormed()).replace(/['()*]/g, (one) => `%${one.charCodeAt(0).toString(16)}`)

async function readJson(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => undefined)
  return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
}

function readObject(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Lit les champs présents. undefined si l'un d'eux est invalide. */
function readChange(body: Record<string, unknown>): TreeChange | undefined {
  const change: TreeChange = {}
  if (body.name !== undefined) {
    const name = readTreeName(body.name)
    if (name === undefined) return undefined
    change.name = name
  }
  if (body.color !== undefined) {
    if (!isTreeColor(body.color)) return undefined
    change.color = body.color
  }
  if (body.status !== undefined) {
    if (!isTreeStatus(body.status)) return undefined
    change.status = body.status
  }
  if (body.rootId !== undefined) {
    if (!Number.isSafeInteger(body.rootId)) return undefined
    change.rootId = body.rootId as number
  }
  return change
}

/** Lit les champs présents. undefined si l'un d'eux est invalide. */
function readShareInput({ role, seesLiving, canDownload, branch: asked }: Record<string, unknown>): Partial<ShareInput> | undefined {
  if ((role !== undefined && !isShareRole(role)) || [seesLiving, canDownload].some((one) => one !== undefined && typeof one !== 'boolean')) return undefined
  const branch = asked === undefined || asked === null ? asked : readShareBranch(asked)
  if (asked != null && !branch) return undefined
  return { ...(role !== undefined && { role }), ...(branch !== undefined && { branch }), ...(seesLiving !== undefined && { seesLiving: seesLiving as boolean }), ...(canDownload !== undefined && { canDownload: canDownload as boolean }) }
}

function readAnswers(value: unknown): ImportAnswers | undefined {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null) return undefined
  const entries = Object.entries(value)
  return entries.every(([, answer]) => answer === null || typeof answer === 'string') ? (Object.fromEntries(entries) as ImportAnswers) : undefined
}

function readChoices(value: unknown): ImportChoices | undefined {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null) return undefined
  const entries = Object.entries(value)
  return entries.every(([, side]) => side === 'mine' || side === 'file') ? (Object.fromEntries(entries) as ImportChoices) : undefined
}

interface Variables {
  userId: string
  /** Absente sans connexion. */
  sessionId?: string
  scope: TreeScope
}

export function createApi({ db, dataDir, jobs, exports, printer, login, backups, download = downloadFile }: ApiOptions) {
  const api = new Hono<{ Variables: Variables }>()
  const shields = new Shields()
  const search = new TreeSearch(db, shields)
  // L'aperçu d'un import cite des personnes : il n'est pas pour les invités.
  const summary = (scope: TreeScope): TreeSummary => ({ ...readTree(db, scope, shields), proposals: seesProposals(scope) ? countPending(db, scope) : 0, job: isOwner(scope) ? jobs.get(scope) : null })

  const isHidden = (scope: TreeScope, personId: number | undefined) => personId !== undefined && (shields.of(db, scope)?.hidden.has(personId) ?? false)

  // Une page d'un autre site ne doit pas pouvoir agir sur l'application ouverte dans le navigateur.
  api.use(async (c, next) => {
    const origin = c.req.header('origin')
    if (!['GET', 'HEAD'].includes(c.req.method) && origin !== undefined) {
      const host = URL.parse(origin)?.host
      // Ces portes ne lisent aucun cookie : le navigateur n'y prête ses droits à personne.
      const isClaude = origin === CLAUDE_ORIGIN && CLAUDE_ROUTES.test(c.req.path)
      if (!isClaude && (!host || host !== c.req.header('host'))) return c.json({ error: 'Requête refusée : elle vient d’un autre site.' }, 403)
    }
    c.header('Cache-Control', 'no-store')
    await next()
  })

  // Dernière barrière du mode sans connexion : il ne répond jamais derrière un nom de domaine ou un proxy.
  if (login.mode === 'local') {
    api.use(async (c, next) => {
      const isRelayed = PROXY_HEADERS.some((name) => c.req.header(name) !== undefined)
      if (isRelayed || !isLoopback(new URL(c.req.url).hostname)) {
        return c.json({ error: 'Sans connexion Google, l’application ne répond qu’à cet ordinateur.' }, 403)
      }
      await next()
    })
  }

  const readSession = async (c: Context): Promise<{ userId: string; sessionId?: string } | undefined> => {
    if (login.mode === 'local') return { userId: login.owner }
    const found = await login.auth.api.getSession({ headers: c.req.raw.headers })
    return found ? { userId: found.user.id, sessionId: found.session.id } : undefined
  }

  // Routes ouvertes sans connexion. Elles ne donnent aucune donnée d'arbre.
  if (login.mode === 'google') {
    for (const [method, path] of AUTH_ROUTES) api.on(method, path, (c) => login.auth.handler(c.req.raw))
  }
  api.get('/session', async (c) => {
    const session = await readSession(c)
    return c.json<SessionInfo>({ mode: login.mode, isSignedIn: session !== undefined, isOwner: session !== undefined && hasOwnSpace(db, session.userId) })
  })
  // Affiché sur la page publique de confidentialité, à la demande du propriétaire.
  api.get('/contact', (c) => c.json(readContact(db)))
  api.get('/health/backup', (c) => {
    if (!backups) return c.json({ error: 'Les sauvegardes ne sont pas configurées.' }, 404)
    const report = backups.report()
    return c.json(report, report.status === 'ok' ? 200 : 503)
  })

  // Claude, avec son jeton. Hors des sessions : ni l'un ni l'autre n'ouvre la porte de l'autre.
  const claudeFiles = new ClaudeFiles(db, dataDir, (address) => download(address))
  const claudeDoor = createClaudeDoor(db, shields, claudeFiles, login.mode === 'google' ? login.publicUrl : undefined)
  api.all('/mcp', (c) => claudeDoor(c.req.raw))
  // Claude envoie ici un fichier de son espace de travail. L'adresse elle-même est la clé : elle ne sert qu'à un fichier.
  api.put('/claude-files/:token', bodyLimit({ maxSize: MAX_ACT_SIZE, onError: (c) => c.json({ error: 'Ce fichier est trop lourd : 20 Mo au plus.' }, 413) }), async (c) => {
    const { status, body } = await claudeFiles.receive(c.req.param('token') ?? '', new Uint8Array(await c.req.arrayBuffer()))
    return c.json(body, status)
  })
  // claude.ai demande et renouvelle ses jetons. Il ne peut rien obtenir sans un code accepté par le propriétaire.
  const authorizations = login.mode === 'google' ? new ClaudeAuthorizations(db, login.publicUrl) : undefined
  if (authorizations) {
    const oauthLimit = bodyLimit({ maxSize: MAX_OAUTH_BODY, onError: (c) => c.json({ error: 'invalid_request' }, 413) })
    api.post('/oauth/register', oauthLimit, async (c) => {
      const { status, body } = registerClient(await readJson(c))
      return c.json(body, status)
    })
    api.post('/oauth/token', oauthLimit, async (c) => {
      const isForm = /^application\/x-www-form-urlencoded\b/i.test(c.req.header('content-type') ?? '')
      const { status, body } = await authorizations.answer(isForm ? await c.req.text() : '')
      return c.json(body, status)
    })
  }

  // Tout ce qui suit demande d'être connecté.
  api.use(async (c, next) => {
    const session = await readSession(c)
    if (!session) return c.json({ error: 'Connexion nécessaire.' }, 401)
    c.set('userId', session.userId)
    if (session.sessionId !== undefined) c.set('sessionId', session.sessionId)
    await next()
  })

  api.get('/account', (c) => {
    const sessionId = c.get('sessionId')
    if (sessionId === undefined) return c.json({ error: 'Il n’y a pas de compte sans connexion.' }, 404)
    const userId = c.get('userId')
    const account = readAccount(db, userId, sessionId)
    if (!isAdmin(db, userId)) return c.json<AccountInfo>({ ...account, authorized: null, contact: null, backup: null })
    return c.json<AccountInfo>({ ...account, authorized: readAuthorizedAccounts(db), contact: readContact(db), backup: backups?.report() ?? null })
  })
  // Un invité peut partir de lui-même.
  api.delete('/account', async (c) => {
    if (hasOwnSpace(db, c.get('userId'))) return c.json({ error: 'Le compte du propriétaire ne se supprime pas.' }, 403)
    await whenFree(() => deleteGuest(db, c.get('userId')))
    return c.body(null, 204)
  })

  /** Fermé aux simples invités. */
  const ownerOnly = async (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => {
    if (!hasOwnSpace(db, c.get('userId'))) return c.json({ error: 'Seul le propriétaire de l’application peut faire cela.' }, 403)
    await next()
  }
  /** Réglages de l'application entière : seulement les adresses réglées sur le serveur. */
  const adminOnly = async (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => {
    if (!isAdmin(db, c.get('userId'))) return c.json({ error: 'Seul le propriétaire de l’application peut faire cela.' }, 403)
    await next()
  }
  if (login.mode === 'google') {
    api.post('/account/authorized', adminOnly, async (c) => {
      const email = readEmail((await readJson(c)).email)
      if (email === undefined) return c.json({ error: 'Cette adresse n’est pas valide.' }, 400)
      const isDone = await whenFree(() => authorizeAccount(db, email))
      return isDone ? c.json(readAuthorizedAccounts(db), 201) : c.json({ error: 'Cette adresse est déjà autorisée.' }, 409)
    })
    api.delete('/account/authorized/:email', adminOnly, async (c) => {
      const isDone = await whenFree(() => withdrawAccount(db, c.req.param('email') ?? ''))
      return isDone ? c.json(readAuthorizedAccounts(db)) : c.json({ error: 'Cette adresse ne peut pas être retirée ici.' }, 409)
    })
  }
  api.put('/account/contact', adminOnly, async (c) => {
    const body = await readJson(c)
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const email = body.email === '' ? '' : readEmail(body.email)
    if (name.length > CONTACT_NAME_MAX || email === undefined) return c.json({ error: 'Ce nom ou cette adresse n’est pas valide.' }, 400)
    await whenFree(() => saveContact(db, { name, email }))
    return c.body(null, 204)
  })
  // Déconnecte un appareil, ou tous les autres que celui en cours.
  api.delete('/account/devices/:id', async (c) => {
    const isDone = await whenFree(() => revokeSessions(db, c.get('userId'), { id: c.req.param('id') }))
    return isDone ? c.body(null, 204) : c.json({ error: 'Cet appareil n’est plus connecté.' }, 404)
  })
  api.delete('/account/devices', async (c) => {
    const sessionId = c.get('sessionId')
    if (sessionId !== undefined) await whenFree(() => revokeSessions(db, c.get('userId'), { except: sessionId }))
    return c.body(null, 204)
  })

  // Connexions de Claude. Le jeton n'apparaît que dans la réponse à la création.
  const FULL = `Tu as déjà ${MAX_CLAUDE_LINKS} connexions. Coupes-en une avant d’en créer une autre.`
  api.use('/claude', ownerOnly)
  api.use('/claude/*', ownerOnly)
  api.get('/claude', (c) => c.json(readClaudeLinks(db, c.get('userId'))))
  api.post('/claude', async (c) => {
    const [userId, body] = [c.get('userId'), await readJson(c)]
    const [name, trees] = [readLinkName(body.name), readClaudeTrees(body.trees)]
    if (name === undefined || !trees) return c.json({ error: 'Donne un nom à cette connexion et choisis au moins un arbre.' }, 400)
    const token = newToken()
    const outcome = await whenFree(() => createClaudeLink(db, userId, { name, trees }, hashToken(token)))
    if (outcome === 'full') return c.json({ error: FULL }, 409)
    if (outcome === 'refused') return c.json({ error: 'Un de ces arbres n’existe pas.' }, 404)
    return c.json<NewClaudeLink>({ token, links: readClaudeLinks(db, userId) }, 201)
  })
  // Réponse à la page d'autorisation de claude.ai. Le serveur relit la demande : la page a pu être ouverte par n'importe qui.
  if (authorizations && login.mode === 'google') {
    api.post('/claude/authorization', async (c) => {
      const [userId, body] = [c.get('userId'), await readJson(c)]
      const [name, trees] = [readLinkName(body.name), readClaudeTrees(body.trees)]
      const request = typeof body.query === 'string' ? readAuthorization(body.query, login.publicUrl) : undefined
      if (!request) return c.json({ error: 'Cette demande ne vient pas de claude.ai, ou elle est incomplète. Recommence depuis Claude.' }, 400)
      if (name === undefined || !trees) return c.json({ error: 'Donne un nom à cette connexion et choisis au moins un arbre.' }, 400)
      const obstacle = claudeLinkObstacle(db, userId, trees)
      if (obstacle === 'full') return c.json({ error: FULL }, 409)
      if (obstacle === 'refused') return c.json({ error: 'Un de ces arbres n’existe pas.' }, 404)
      return c.json({ url: authorizations.accept(userId, { name, trees }, request) })
    })
  }
  api.patch('/claude/:linkId', async (c) => {
    const trees = readClaudeTrees((await readJson(c)).trees)
    if (!trees) return c.json({ error: 'Choisis au moins un arbre, ou coupe la connexion.' }, 400)
    const isDone = await whenFree(() => changeClaudeLink(db, c.get('userId'), c.req.param('linkId'), trees))
    return isDone ? c.json(readClaudeLinks(db, c.get('userId'))) : c.json({ error: 'Cette connexion ou un de ces arbres n’existe plus.' }, 404)
  })
  api.delete('/claude/:linkId', async (c) => {
    const isDone = await whenFree(() => revokeClaudeLink(db, c.get('userId'), c.req.param('linkId')))
    return isDone ? c.json(readClaudeLinks(db, c.get('userId'))) : c.json({ error: 'Cette connexion est déjà coupée.' }, 404)
  })

  // Contrôle d'accès de toutes les routes d'un arbre, présentes et à venir.
  const control = async (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => {
    const id = c.req.param('treeId') ?? ''
    const scope = /^\d{1,15}$/.test(id) ? openTree(db, c.get('userId'), Number(id)) : undefined
    if (!scope) return c.json({ error: 'Cet arbre n’existe pas.' }, 404)
    // Une route qui n'est pas dans la liste reste au propriétaire, celles des lots à venir comprises.
    const path = c.req.path.replace(/^(\/api)?\/trees\/\d+/, '')
    const isAllowed = isOwner(scope) || GUEST_ROUTES.some(([method, pattern, check]) => method === c.req.method && pattern.test(path) && check(scope))
    if (!isAllowed) return c.json({ error: 'Tu n’as pas le droit de faire cela dans cet arbre.' }, 403)
    c.set('scope', scope)
    await next()
  }
  api.use('/trees/:treeId', control)
  api.use('/trees/:treeId/*', control)

  api.get('/trees', (c) => c.json(openAllTrees(db, c.get('userId')).map(summary)))

  api.post('/trees', ownerOnly, async (c) => {
    const { name, color, status = 'active' } = readChange(await readJson(c)) ?? {}
    if (name === undefined || color === undefined) return c.json({ error: 'Donne un nom et une couleur à l’arbre.' }, 400)
    const id = await whenFree(() => createTree(db, c.get('userId'), { name, color, status }))
    return c.json(summary(openTree(db, c.get('userId'), id)!), 201)
  })

  api.get('/trees/:treeId', (c) => c.json(summary(c.get('scope'))))

  api.patch('/trees/:treeId', async (c) => {
    const change = readChange(await readJson(c))
    if (!change || Object.keys(change).length === 0) return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const scope = c.get('scope')
    if (!isOwner(scope) && Object.keys(change).some((key) => key !== 'rootId')) return c.json({ error: 'Seul le propriétaire peut changer cela.' }, 403)
    // Même réponse que pour une personne absente : rien n'est dit de plus.
    const isDone = !isHidden(scope, change.rootId) && (await whenFree(() => updateTree(db, scope, change)))
    return isDone ? c.json(summary(scope)) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 400)
  })

  api.delete('/trees/:treeId', async (c) => {
    const scope = c.get('scope')
    await jobs.cancel(scope)
    await exports.discard(scope.treeId)
    await whenFree(() => deleteTree(db, scope))
    await tidyTreeFiles(dataDir, scope.treeId, { folders: [], photos: new Set(), canRestore: false })
    return c.body(null, 204)
  })

  // Partage. Sans connexion, personne d'autre ne peut ouvrir l'application : rien à partager.
  api.use('/trees/:treeId/shares/*', async (c, next) => {
    if (login.mode === 'local') return c.json({ error: 'Le partage se règle dans l’application en ligne.' }, 409)
    await next()
  })
  api.get('/trees/:treeId/shares', (c) => c.json(readShares(db, c.get('scope'))))
  api.post('/trees/:treeId/shares', async (c) => {
    const body = await readJson(c)
    const [email, input] = [readEmail(body.email), readShareInput(body)]
    if (email === undefined) return c.json({ error: 'Cette adresse n’est pas valide.' }, 400)
    if (input?.role === undefined || input.seesLiving === undefined) return c.json({ error: 'Ce droit n’est pas valide.' }, 400)
    // Sans réponse, le téléchargement reste fermé : un fichier emporté ne se reprend pas.
    const { role, seesLiving, canDownload = false, branch = null } = input
    const isDone = await whenFree(() => inviteGuest(db, c.get('scope'), email, { role, seesLiving, canDownload, branch }))
    return isDone ? c.json(readShares(db, c.get('scope')), 201) : c.json({ error: 'C’est ton adresse : tu as déjà accès à cet arbre.' }, 400)
  })
  api.patch('/trees/:treeId/shares/:userId', async (c) => {
    const change = readShareInput(await readJson(c))
    if (!change || Object.keys(change).length === 0) return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const isDone = await whenFree(() => changeShare(db, c.get('scope'), c.req.param('userId'), change))
    return isDone ? c.json(readShares(db, c.get('scope'))) : c.json({ error: 'Cette personne n’a plus accès à cet arbre.' }, 404)
  })
  api.delete('/trees/:treeId/shares/:userId', async (c) => {
    const isDone = await whenFree(() => removeShare(db, c.get('scope'), c.req.param('userId')))
    return isDone ? c.json(readShares(db, c.get('scope'))) : c.json({ error: 'Cette personne n’a plus accès à cet arbre.' }, 404)
  })

  api.get('/trees/:treeId/downloads', (c) => c.json(readDownloads(db, c.get('scope'))))

  // Tout l'arbre d'un coup : la réponse est compressée, elle pèse plusieurs mégaoctets sur un grand arbre.
  api.get('/trees/:treeId/compact', compress(), (c) => c.json(readCompactTree(db, c.get('scope'), shields) ?? null))

  api.get('/trees/:treeId/people/:personId', (c) => {
    const id = readId(c.req.param('personId'))
    const details = id === undefined ? undefined : readPersonDetails(db, c.get('scope'), id, shields)
    return details ? c.json(details) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 404)
  })

  // Information ignorée : PUT la marque, DELETE la signale de nouveau.
  api.on(['PUT', 'DELETE'], '/trees/:treeId/people/:personId/exemptions/:field', async (c) => {
    const [id, field] = [readId(c.req.param('personId')), c.req.param('field')]
    if (!isMissingField(field)) return c.json({ error: 'Cette information n’existe pas.' }, 400)
    const isDone = id !== undefined && !isHidden(c.get('scope'), id) && (await whenFree(() => markField(db, c.get('scope'), [id], field, c.req.method === 'PUT')))
    return isDone ? c.body(null, 204) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 404)
  })

  // La même chose pour plusieurs personnes : toutes, ou aucune.
  api.post('/trees/:treeId/exemptions', async (c) => {
    const { field, isMarked, personIds } = await readJson(c)
    const isValid = isMissingField(field) && typeof isMarked === 'boolean' && Array.isArray(personIds) && personIds.length > 0 && personIds.every((id) => Number.isSafeInteger(id))
    if (!isValid) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const ids = personIds as number[]
    const isDone = !ids.some((id) => isHidden(c.get('scope'), id)) && (await whenFree(() => markField(db, c.get('scope'), ids, field, isMarked)))
    return isDone ? c.body(null, 204) : c.json({ error: 'Une de ces personnes n’est pas dans l’arbre.' }, 404)
  })

  // Position d'un lieu choisie sur la carte. `position` à null rend la position automatique.
  api.put('/trees/:treeId/places', async (c) => {
    const [scope, { place, position, isApproximate = null }] = [c.get('scope'), await readJson(c)]
    if (typeof place !== 'string' || (position !== null && !isPosition(position)) || (isApproximate !== null && typeof isApproximate !== 'boolean')) return c.json({ error: 'Cette position n’est pas valide.' }, 400)
    // Un lieu que seule une personne masquée habite n'existe pas pour cet invité.
    const isKnown = scope.seesLiving || readCompactTree(db, scope, shields)?.places?.includes(place) === true
    const isDone = isKnown && (await whenFree(() => placeOnMap(db, scope, place, position, isApproximate)))
    return isDone ? c.body(null, 204) : c.json({ error: 'Ce lieu n’est pas dans l’arbre.' }, 404)
  })

  /** Réponse à une modification ou à une annulation. */
  const answerEdit = (c: Context<{ Variables: Variables }>, outcome: EditOutcome, stale: string, scope = c.get('scope')) => {
    if (outcome.state === 'missing') return c.json({ error: 'Cette fiche n’est plus dans l’arbre.' }, 404)
    if (outcome.state === 'stale') return c.json({ error: stale }, 409)
    return c.json<EditAnswer>({
      tree: summary(scope),
      changeId: outcome.state === 'done' ? outcome.changeId : null,
      ...(outcome.state === 'done' && outcome.personId != null && { personId: outcome.personId }),
      ...(outcome.state === 'done' && outcome.actId !== undefined && { actId: outcome.actId }),
    })
  }
  /** Un import remplace tout l'arbre : une saisie faite pendant qu'il se prépare serait perdue sans être annoncée. */
  const refuseDuringImport = async (c: Context<{ Variables: Variables }>, next: () => Promise<void>) => {
    const job = jobs.get(c.get('scope'))
    if (job && job.state !== 'failed') return c.json({ error: 'Un import est en cours pour cet arbre. Termine-le ou annule-le avant de modifier une fiche.' }, 409)
    await next()
  }

  // Modifie une personne ou une union.
  api.post('/trees/:treeId/records/:recordId/edits', refuseDuringImport, async (c) => {
    const [id, body] = [readId(c.req.param('recordId') ?? ''), await readJson(c)]
    const edit = readEdit(body.edit)
    if (!edit || typeof body.revision !== 'string') return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const { revision } = body
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await whenFree(() => editRecord(db, c.get('scope'), id, revision, edit))
    return answerEdit(c, outcome, 'Cette fiche a changé entre-temps. Ferme la fenêtre, relis la fiche, puis recommence.')
  })

  // Ajoute, relie, détache ou supprime une personne.
  api.post('/trees/:treeId/relatives', refuseDuringImport, async (c) => {
    const body = await readJson(c)
    const edit = readRelativeEdit(body.edit)
    if (!edit || typeof body.version !== 'string') return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const { version } = body
    const outcome = await whenFree(() => editRelatives(db, c.get('scope'), version, edit))
    return answerEdit(c, outcome, 'L’arbre a changé entre-temps. Vérifie ses liens de famille, puis recommence.')
  })

  // Photos d'une personne. Le navigateur les a déjà réduites, ce qui retire aussi leur lieu et leur appareil.
  const photoLimit = bodyLimit({ maxSize: MAX_PHOTO_SIZE + 64 * 1024, onError: (c) => c.json({ error: 'Cette photo est trop lourde.' }, 413) })
  const readForm = async (c: Context) => {
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, string | File>)
    const { photo } = form
    return { form, photo: photo instanceof File ? new Uint8Array(await photo.arrayBuffer()) : undefined }
  }
  const savePhotos = (scope: TreeScope, contents: readonly Uint8Array[], write: (names: string[]) => EditOutcome): Promise<EditOutcome> =>
    keepPhotos({ dataDir, treeId: scope.treeId }, contents, write, ({ state }) => state === 'done')
  const savePhoto = (scope: TreeScope, content: Uint8Array, write: (name: string) => EditOutcome) => savePhotos(scope, [content], ([name]) => write(name!))
  const STALE_PHOTOS = 'Cette fiche a changé entre-temps. Regarde ses photos, puis recommence.'
  api.post('/trees/:treeId/people/:personId/photos', refuseDuringImport, photoLimit, async (c) => {
    const [scope, id, { form, photo }] = [c.get('scope'), readId(c.req.param('personId') ?? ''), await readForm(c)]
    const caption = readLine(form.caption ?? '')
    if (!photo || caption === undefined) return c.json({ error: 'Cette photo n’est pas valide.' }, 400)
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await savePhoto(scope, photo, (name) => addPhoto(db, scope, id, name, caption))
    return answerEdit(c, outcome, STALE_PHOTOS)
  })
  api.post('/trees/:treeId/people/:personId/portrait', refuseDuringImport, photoLimit, async (c) => {
    const [scope, id, { form, photo }] = [c.get('scope'), readId(c.req.param('personId') ?? ''), await readForm(c)]
    const { revision, recordId, left, top, size } = form
    const image = typeof recordId === 'string' ? readId(recordId) : undefined
    const crop = readCrop({ left: Number(left), top: Number(top), size: Number(size) })
    if (!photo || typeof revision !== 'string' || image === undefined || !crop) return c.json({ error: 'Ce portrait n’est pas valide.' }, 400)
    const outcome: EditOutcome = id === undefined ? { state: 'missing' }
      : await savePhoto(scope, photo, (name) => editPhotos(db, scope, id, revision, { kind: 'portrait', recordId: image, name, crop }))
    return answerEdit(c, outcome, STALE_PHOTOS)
  })
  api.post('/trees/:treeId/people/:personId/photo-edits', refuseDuringImport, async (c) => {
    const [scope, id, body] = [c.get('scope'), readId(c.req.param('personId') ?? ''), await readJson(c)]
    const edit = readPhotoEdit(body.edit)
    if (!edit || typeof body.revision !== 'string') return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const { revision } = body
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await whenFree(() => editPhotos(db, scope, id, revision, edit))
    return answerEdit(c, outcome, STALE_PHOTOS)
  })

  // Actes : sources, transcriptions et images, avec les personnes qu'ils citent.
  api.get('/trees/:treeId/acts', compress(), (c) => c.json(readActs(db, c.get('scope'))))
  api.get('/trees/:treeId/acts/:actId', (c) => {
    const id = readId(c.req.param('actId'))
    const act = id === undefined ? undefined : readAct(db, c.get('scope'), id)
    return act ? c.json(act) : c.json({ error: 'Cet acte n’est pas dans l’arbre.' }, 404)
  })
  const actLimit = bodyLimit({ maxSize: MAX_ACT_IMAGES * MAX_PHOTO_SIZE, onError: (c) => c.json({ error: 'Ces images sont trop lourdes. Envoie-les en plusieurs fois.' }, 413) })
  api.post('/trees/:treeId/acts', refuseDuringImport, actLimit, async (c) => {
    const form = await c.req.parseBody({ all: true }).catch(() => ({}) as Record<string, string | File | (string | File)[]>)
    const files = [form.photo ?? []].flat()
    const edit = readActEdit(typeof form.edit === 'string' ? readObject(form.edit) : undefined)
    const { version } = form
    if (!edit || typeof version !== 'string' || files.length > MAX_ACT_IMAGES || !files.every((one) => one instanceof File)) return c.json({ error: 'Cet acte n’est pas valide.' }, 400)
    const images: Uint8Array[] = []
    for (const file of files) images.push(new Uint8Array(await file.arrayBuffer()))
    const outcome = await savePhotos(c.get('scope'), images, (names) => editActs(db, c.get('scope'), version, edit, names))
    return answerEdit(c, outcome, 'L’arbre a changé entre-temps. Vérifie ta saisie, puis enregistre de nouveau.')
  })

  // Contrôles de cohérence : le navigateur les calcule, le serveur garde les seuils et ce qui est jugé normal.
  api.get('/trees/:treeId/checks', (c) => c.json(readChecks(db, c.get('scope'))))
  api.post('/trees/:treeId/checks', async (c) => {
    const body = await readJson(c)
    const exception = readException(body)
    if (!exception || typeof body.isNormal !== 'boolean') return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const isDone = await whenFree(() => markCheck(db, c.get('scope'), exception, body.isNormal as boolean))
    return isDone ? c.json(readChecks(db, c.get('scope'))) : c.json({ error: 'Cette personne n’est plus dans l’arbre.' }, 404)
  })
  api.put('/trees/:treeId/checks/limits', async (c) => {
    const limits = readLimits(await readJson(c))
    if (!limits) return c.json({ error: 'Un de ces seuils n’est pas valide.' }, 400)
    await whenFree(() => saveCheckLimits(db, c.get('scope'), limits))
    return c.json(readChecks(db, c.get('scope')))
  })

  // Doublons : le navigateur les cherche, le serveur garde les paires jugées différentes et réunit les fiches.
  api.get('/trees/:treeId/duplicates', (c) => c.json({ distinct: readDistinct(db, c.get('scope')) }))
  api.post('/trees/:treeId/duplicates', async (c) => {
    const { personIds, isDistinct } = await readJson(c)
    const pair = readPair(personIds)
    if (!pair || typeof isDistinct !== 'boolean') return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const isDone = await whenFree(() => markDistinct(db, c.get('scope'), pair, isDistinct))
    return isDone ? c.json({ distinct: readDistinct(db, c.get('scope')) }) : c.json({ error: 'Une de ces personnes n’est plus dans l’arbre.' }, 404)
  })
  api.get('/trees/:treeId/merges/:keptId/:otherId', (c) => c.json(readMergePreview(db, c.get('scope'), Number(c.req.param('keptId')), Number(c.req.param('otherId')))))
  api.post('/trees/:treeId/merges', refuseDuringImport, async (c) => {
    const body = await readJson(c)
    const edit = readMerge(body)
    if (!edit || typeof body.version !== 'string') return c.json({ error: 'Cette fusion n’est pas valide.' }, 400)
    const { version } = body
    const outcome = await whenFree(() => mergeRecords(db, c.get('scope'), version, edit))
    return answerEdit(c, outcome, 'L’arbre a changé entre-temps. Relis les deux fiches, puis recommence.')
  })

  // Même personne dans deux arbres. Seul le propriétaire des deux arbres relie ; une fiche ou un arbre fermé répond comme s'il n'existait pas.
  api.get('/trees/:treeId/links', compress(), (c) => c.json(readLinks(db, c.get('scope'), shields)))
  api.post('/trees/:treeId/links', async (c) => {
    const [scope, change] = [c.get('scope'), readLinkChange(await readJson(c))]
    if (!change || change.otherTreeId === scope.treeId) return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const other = openTree(db, scope.userId, change.otherTreeId)
    if (!other || !isOwner(other)) return c.json({ error: 'Cet arbre n’existe pas.' }, 404)
    const isDone = await whenFree(() => linkPeople(db, scope, change.personId, other, change.otherId, change.state))
    return isDone ? c.json(readLinks(db, scope, shields)) : c.json({ error: 'Une de ces personnes n’est plus dans son arbre.' }, 404)
  })

  // Copie vers un autre arbre. L'arbre de l'adresse est seulement lu : c'est l'autre qui change. Réservée au propriétaire des deux.
  const readCopyRequest = async (c: Context<{ Variables: Variables }>) => {
    const [scope, input] = [c.get('scope'), readCopyInput(await readJson(c))]
    if (!input || input.otherTreeId === scope.treeId) return { refusal: c.json({ error: 'Cette copie n’est pas valide.' }, 400) }
    const other = openTree(db, scope.userId, input.otherTreeId)
    if (!other || !isOwner(other)) return { refusal: c.json({ error: 'Cet arbre n’existe pas.' }, 404) }
    const job = jobs.get(other)
    if (job && job.state !== 'failed') return { refusal: c.json({ error: 'Un import est en cours pour cet arbre. Termine-le ou annule-le avant d’y copier quelqu’un.' }, 409) }
    const copy = await readCopy(db, dataDir, scope, other, input)
    return copy ? { scope, other, input, copy } : { refusal: c.json({ error: 'Un des deux arbres a changé entre-temps. Relis ce qui sera copié, puis recommence.' }, 409) }
  }
  api.post('/trees/:treeId/copies/preview', async (c) => {
    const request = await readCopyRequest(c)
    return request.refusal ?? c.json<CopyPreview>(request.copy.preview)
  })
  api.post('/trees/:treeId/copies', refuseDuringImport, async (c) => {
    const request = await readCopyRequest(c)
    if (request.refusal) return request.refusal
    const { scope, other, copy: { files: { files, nameFile } } } = request
    let { input } = request
    if (input.otherVersion === '') {
      await jobs.startEmpty(other)
      input = { ...input, otherVersion: readVersion(db, other) ?? '' }
    }
    const outcome = await keepCopies({ dataDir, treeId: other.treeId }, files, () => copyPeople(db, scope, other, input, nameFile), ({ state }) => state === 'done')
    return answerEdit(c, outcome, 'Un des deux arbres a changé entre-temps. Relis ce qui sera copié, puis recommence.', other)
  })

  // Journal de recherche : privé, donc absent de GUEST_ROUTES. Chaque écriture rend le journal entier.
  const GONE = 'Cette lecture n’est plus dans le journal.'
  const INVALID = 'Cette lecture n’est pas valide.'
  api.get('/trees/:treeId/readings', compress(), (c) => c.json(readJournal(db, c.get('scope'))))
  api.post('/trees/:treeId/readings', async (c) => {
    const reading = readReading(await readJson(c))
    if (!reading) return c.json({ error: INVALID }, 400)
    await whenFree(() => saveReading(db, c.get('scope'), reading))
    return c.json(readJournal(db, c.get('scope')), 201)
  })
  api.put('/trees/:treeId/readings/:readingId', async (c) => {
    const [id, reading] = [readId(c.req.param('readingId')), readReading(await readJson(c))]
    if (!reading) return c.json({ error: INVALID }, 400)
    const isDone = id !== undefined && (await whenFree(() => saveReading(db, c.get('scope'), reading, id)))
    return isDone ? c.json(readJournal(db, c.get('scope'))) : c.json({ error: GONE }, 404)
  })
  api.delete('/trees/:treeId/readings/:readingId', async (c) => {
    const id = readId(c.req.param('readingId'))
    const isDone = id !== undefined && (await whenFree(() => deleteReading(db, c.get('scope'), id)))
    return isDone ? c.json(readJournal(db, c.get('scope'))) : c.json({ error: GONE }, 404)
  })

  // Dossiers d'énigme : privés eux aussi, comme les témoins de tout l'arbre. Chaque écriture rend tous les dossiers.
  const NO_CASE = 'Ce dossier n’existe plus.'
  const BAD_CASE = 'Ce dossier n’est pas valide.'
  api.get('/trees/:treeId/citations', compress(), (c) => c.json(readCitations(db, c.get('scope'))))
  api.get('/trees/:treeId/cases', compress(), (c) => c.json(readCases(db, c.get('scope'))))
  api.post('/trees/:treeId/cases', async (c) => {
    const input = readCase(await readJson(c))
    if (!input) return c.json({ error: BAD_CASE }, 400)
    const id = await whenFree(() => openCase(db, c.get('scope'), input))
    return c.json({ id, cases: readCases(db, c.get('scope')) }, 201)
  })
  api.put('/trees/:treeId/cases/:caseId', async (c) => {
    const [id, body] = [readId(c.req.param('caseId')), await readJson(c)]
    const [input, { revision }] = [readCase(body), body]
    if (!input || !isRank(revision)) return c.json({ error: BAD_CASE }, 400)
    const outcome = id === undefined ? 'missing' : await whenFree(() => saveCase(db, c.get('scope'), id, revision, input))
    if (outcome === 'missing') return c.json({ error: NO_CASE }, 404)
    if (outcome === 'stale') return c.json({ error: 'Ce dossier a changé entre-temps. Vérifie ta saisie, puis enregistre de nouveau.' }, 409)
    return c.json(readCases(db, c.get('scope')))
  })
  api.delete('/trees/:treeId/cases/:caseId', async (c) => {
    const id = readId(c.req.param('caseId'))
    const isDone = id !== undefined && (await whenFree(() => deleteCase(db, c.get('scope'), id)))
    return isDone ? c.json(readCases(db, c.get('scope'))) : c.json({ error: NO_CASE }, 404)
  })

  // Commence un arbre sans fichier, par une première personne.
  api.post('/trees/:treeId/start', refuseDuringImport, async (c) => {
    const [scope, person] = [c.get('scope'), readNewPerson((await readJson(c)).person)]
    if (!person) return c.json({ error: 'Cette personne n’est pas valide.' }, 400)
    if (person.given === '' && person.surname === '') return c.json({ error: 'Donne au moins un prénom ou un nom de famille.' }, 400)
    await jobs.startEmpty(scope)
    return answerEdit(c, await whenFree(() => addFirstPerson(db, scope, person)), 'Cet arbre contient déjà des personnes.')
  })

  api.get('/trees/:treeId/changes', (c) => {
    const [personId, before] = [readId(c.req.query('person') ?? ''), readId(c.req.query('before') ?? '')]
    return c.json(readHistory(db, c.get('scope'), { personId, before }))
  })
  api.post('/trees/:treeId/changes/:changeId/undo', refuseDuringImport, async (c) => {
    const id = readId(c.req.param('changeId') ?? '')
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await whenFree(() => undoChange(db, c.get('scope'), id))
    return answerEdit(c, outcome, 'Cette fiche a changé depuis. Annule d’abord les changements plus récents.')
  })

  // Propositions de Claude et des proches. Seule une session de l'application les tranche : le jeton de Claude n'ouvre aucune de ces routes.
  api.get('/trees/:treeId/proposals', compress(), (c) => c.json(readProposals(db, c.get('scope'), c.req.query('view') === 'decided' ? 'decided' : 'pending')))
  api.get('/trees/:treeId/drafts', compress(), (c) => c.json(readDrafts(db, c.get('scope'))))
  // Un proche propose. Rien n'entre dans l'arbre : sa proposition rejoint la file.
  api.post('/trees/:treeId/proposals', refuseDuringImport, async (c) => {
    const [scope, body] = [c.get('scope'), await readJson(c)]
    if (!canPropose(scope)) return c.json({ error: 'Tu peux modifier cet arbre directement.' }, 409)
    const [proposal, { replaces }] = [readProposal(body.proposal), body]
    if (!proposal || (replaces !== undefined && !isRank(replaces))) return c.json({ error: 'Cette proposition n’est pas valide.' }, 400)
    const { id, title } = await whenFree(() => contribute(db, scope, proposal, replaces))
    return c.json<SentProposal>({ tree: summary(scope), id, title }, replaces === undefined ? 201 : 200)
  })
  api.post('/trees/:treeId/proposals/withdraw', async (c) => {
    const [scope, { ids }] = [c.get('scope'), await readJson(c)]
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_PENDING || !ids.every(isRank)) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const isDone = canPropose(scope) && (await whenFree(() => withdrawProposals(db, scope, ids as number[])))
    return isDone ? c.json(summary(scope)) : c.json({ error: 'Cette proposition n’est plus en attente.' }, 409)
  })
  api.post('/trees/:treeId/proposals/accept', refuseDuringImport, async (c) => {
    const { proposals: list, correction } = await readJson(c)
    const isValid = Array.isArray(list) && list.length > 0 && list.length <= MAX_PENDING && list.every((one) => isFields(one) && isRank(one.id) && typeof one.revision === 'string')
    if (!isValid) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const outcome = await whenFree(() => acceptProposals(db, c.get('scope'), list as { id: number; revision: string }[], correction))
    if (outcome.state === 'missing') return c.json({ error: 'Cette proposition n’existe plus.' }, 404)
    return answerEdit(c, outcome, 'Cette proposition ou l’arbre a changé entre-temps. Relis-la, puis recommence.')
  })
  api.post('/trees/:treeId/proposals/refuse', async (c) => {
    const { ids, reason = '' } = await readJson(c)
    const refusal = readText(reason, REFUSAL_MAX)?.trim()
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_PENDING || !ids.every(isRank) || refusal === undefined) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const isDone = await whenFree(() => refuseProposals(db, c.get('scope'), ids as number[], refusal))
    return isDone ? c.json(summary(c.get('scope'))) : c.json({ error: 'Cette proposition n’est plus en attente.' }, 409)
  })
  api.post('/trees/:treeId/proposals/:proposalId/reopen', async (c) => {
    const id = readId(c.req.param('proposalId') ?? '')
    const isDone = id !== undefined && (await whenFree(() => reopenProposal(db, c.get('scope'), id)))
    return isDone ? c.json(summary(c.get('scope'))) : c.json({ error: 'Cette proposition n’est plus refusée.' }, 409)
  })

  /** Envoie un fichier. Le navigateur le garde, mais redemande à chaque fois : les droits sont donc toujours vérifiés. */
  const sendFile = async (c: Context, path: string, tag: string, title: string, isDownload = false) => {
    const size = (await stat(path).catch(() => undefined))?.size
    if (size === undefined) return c.json({ error: 'Ce fichier n’est pas dans l’arbre.' }, 404)
    c.header('Cache-Control', 'private, no-cache')
    c.header('ETag', tag)
    c.header('X-Content-Type-Options', 'nosniff')
    if (c.req.header('if-none-match') === tag) return c.body(null, 304)
    const type = isDownload ? undefined : displayedType(path)
    c.header('Content-Type', type ?? 'application/octet-stream')
    c.header('Content-Length', String(size))
    c.header('Content-Disposition', `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeFileName(title)}`)
    return c.body(Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>)
  }
  // Image jointe à une proposition : elle se lit avant la validation, à côté de ce qu'elle prouve.
  api.get('/trees/:treeId/proposals/:proposalId/files/:rank', async (c) => {
    const [scope, id, rank] = [c.get('scope'), readId(c.req.param('proposalId')), readId(c.req.param('rank'))]
    const name = id === undefined || rank === undefined ? undefined : readProposalFile(db, scope, id, rank)
    if (name === undefined) return c.json({ error: 'Ce fichier n’est plus joint à cette proposition.' }, 404)
    return sendFile(c, join(dataPaths(dataDir).photos(scope.treeId), name), `"${name}"`, `acte.${typeOfFile(name)}`)
  })
  const proofLimit = bodyLimit({ maxSize: MAX_ACT_SIZE + 64 * 1024, onError: (c) => c.json({ error: 'Ce fichier est trop lourd : 20 Mo au plus.' }, 413) })
  api.post('/trees/:treeId/proposals/:proposalId/files', proofLimit, async (c) => {
    const [scope, id, { photo }] = [c.get('scope'), readId(c.req.param('proposalId') ?? ''), await readForm(c)]
    if (!photo || id === undefined) return c.json({ error: 'Cette image n’est pas valide.' }, 400)
    const total = await keepPhotos({ dataDir, treeId: scope.treeId, check: checkActFile }, [photo], (names) => attachToProposal(db, scope, id, names), (done) => done !== undefined)
    return total === undefined ? c.json({ error: 'Cette proposition n’est plus en attente.' }, 409) : c.json(summary(scope))
  })
  api.get('/trees/:treeId/people/:personId/portrait', async (c) => {
    const [scope, id] = [c.get('scope'), readId(c.req.param('personId'))]
    const name = id === undefined ? undefined : readPortraitFile(db, scope, id, shields)
    if (name === undefined) return c.json({ error: 'Cette personne n’a pas de portrait.' }, 404)
    return sendFile(c, join(dataPaths(dataDir).photos(scope.treeId), name), `"${name}"`, 'portrait.jpg')
  })

  api.get('/trees/:treeId/media/:recordId/:position', async (c) => {
    const [recordId, position] = [readId(c.req.param('recordId')), readId(c.req.param('position'))]
    const scope = c.get('scope')
    const file = recordId === undefined || position === undefined ? undefined : readMediaFile(db, scope, recordId, position, shields)
    if (!file) return c.json({ error: 'Ce fichier n’est pas dans l’arbre.' }, 404)
    const paths = dataPaths(dataDir)
    const folder = file.folder === null ? paths.photos(scope.treeId) : join(paths.import(scope.treeId, file.folder), MEDIA_FOLDER)
    return sendFile(c, join(folder, file.storedName), `"${file.folder ?? 'photo'}-${file.storedName}"`, file.path)
  })

  // Export. Le propriétaire reçoit tout, un invité seulement ce que l'application lui montre : core/gedcom/guest-copy.ts.
  api.get('/trees/:treeId/export', (c) => c.json(exports.get(c.get('scope'))))
  api.post('/trees/:treeId/export', refuseDuringImport, async (c) => {
    const { format, branch } = await readJson(c)
    const [scope, people] = [c.get('scope'), readBranch(branch)]
    if (!isExportFormat(format) || !people) return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    if (!readReport(db, scope)) return c.json({ error: 'Cet arbre est encore vide.' }, 409)
    return c.json(await exports.start(scope, format, people), 202)
  })
  api.get('/trees/:treeId/export/:exportId', async (c) => {
    const [scope, exportId] = [c.get('scope'), c.req.param('exportId')]
    const file = exports.file(scope, exportId)
    if (!file) return c.json({ error: 'Ce fichier n’est plus disponible. Prépare-le de nouveau.' }, 404)
    const { format, isBranch } = file
    if (!isOwner(scope)) await whenFree(() => recordDownload(db, scope, { exportId, format, isBranch }))
    return sendFile(c, file.path, `"${exportId}"`, file.fileName, true)
  })

  // Document à imprimer. Il part des mêmes lectures que l'écran, donc avec le même masquage : server/pdf/run-print.ts.
  const subjectId = (subject: PrintSubject) =>
    subject.kind === 'family' ? subject.familyId : isWholeTree(subject) ? 'arbre' : subject.kind === 'link' ? `${subject.personId}-${subject.otherId}` : subject.personId
  api.post('/trees/:treeId/print', async (c) => {
    const [scope, request] = [c.get('scope'), readPrintRequest(await readJson(c))]
    if (!request) return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const { pdf, pages, points, fileName, leftOut } = await printer.print(scope, request, c.req.raw.signal)
    if (!isOwner(scope)) {
      // Chaque réglage refait le document : une même fiche ne compte qu'une fois par jour.
      const { subject } = request
      const day = new Date().toISOString().slice(0, 10)
      const exportId = ['pdf', scope.treeId, scope.userId, subject.kind, subjectId(subject), day].join('.')
      await whenFree(() => recordDownload(db, scope, { exportId, format: 'pdf', isBranch: true }))
    }
    c.header('Content-Type', 'application/pdf')
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeFileName(fileName)}`)
    c.header('X-Pages', String(pages))
    c.header('X-Text-Points', `${points.body} ${points.small}`)
    c.header('X-Images-Left-Out', String(leftOut))
    return c.body(pdf as Uint8Array<ArrayBuffer>)
  })

  // Recherche dans tous les arbres de l'utilisateur. Celle de l'arbre actif se fait dans le navigateur.
  api.get('/search', (c) => c.json(search.find(openAllTrees(db, c.get('userId')), (c.req.query('q') ?? '').slice(0, QUERY_MAX))))

  api.get('/trees/:treeId/report', (c) => c.json(readReport(db, c.get('scope')) ?? null))

  // Le corps est le fichier brut. Son nom, qui peut citer une famille, sert seulement à l'affichage.
  api.post('/trees/:treeId/import', async (c) => {
    const fileName = (c.req.query('name') ?? '').trim().slice(0, FILE_NAME_MAX) || 'Fichier sans nom'
    if (c.req.header('content-type') !== 'application/octet-stream' || !c.req.raw.body) {
      return c.json({ error: 'Aucun fichier reçu.' }, 400)
    }
    await jobs.start(c.get('scope'), fileName, Readable.fromWeb(c.req.raw.body as ReadableStream))
    return c.json(summary(c.get('scope')), 202)
  })

  // Points à regarder avant de confirmer un réimport.
  api.get('/trees/:treeId/import/changes', (c) => {
    const kind = MERGE_KINDS.find((one) => one === c.req.query('kind'))
    const from = readId(c.req.query('from') ?? '0')
    if (!kind || from === undefined) return c.json({ error: 'Demande non valide.' }, 400)
    return c.json(jobs.changes(c.get('scope'), kind, from, MERGE_PAGE))
  })

  api.post('/trees/:treeId/import/answers', async (c) => {
    const answers = readAnswers((await readJson(c)).answers)
    if (!answers) return c.json({ error: 'Réponses non valides.' }, 400)
    jobs.answer(c.get('scope'), answers)
    return c.json(summary(c.get('scope')), 202)
  })

  api.post('/trees/:treeId/import/confirm', async (c) => {
    const body = await readJson(c)
    const [answers, choices] = [readAnswers(body.answers), readChoices(body.choices)]
    if (!answers || !choices) return c.json({ error: 'Réponses non valides.' }, 400)
    jobs.confirm(c.get('scope'), answers, choices)
    return c.json(summary(c.get('scope')), 202)
  })

  api.post('/trees/:treeId/import/restore', (c) => {
    const { previous } = summary(c.get('scope'))
    if (!previous) return c.json({ error: 'Il n’y a pas d’état précédent à reprendre.' }, 409)
    jobs.restore(c.get('scope'), previous.fileName)
    return c.json(summary(c.get('scope')), 202)
  })

  api.delete('/trees/:treeId/import', async (c) => {
    await jobs.cancel(c.get('scope'))
    return c.json(summary(c.get('scope')))
  })

  api.onError((error, c) => {
    if (error instanceof PhotoError) return c.json({ error: error.message }, 400)
    if (error instanceof PrintError) return c.json({ error: error.message }, 400)
    if (error instanceof PrinterBusy) return c.json({ error: error.message }, 503)
    if (error instanceof EditError) return c.json({ error: error.message }, 400)
    if (error instanceof ImportConflict) return c.json({ error: error.message }, 409)
    // Le message d'origine peut citer des données : seul le type d'erreur est journalisé.
    console.error(`Erreur inattendue : ${error.name} ${(error as NodeJS.ErrnoException).code ?? ''}`)
    return c.json({ error: 'Une erreur inattendue est survenue. Rien n’a été modifié.' }, 500)
  })
  return api
}
