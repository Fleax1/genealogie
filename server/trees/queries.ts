import { and, asc, count, desc, eq, gt, inArray, like, ne } from 'drizzle-orm'
import { describeDevice, type AccountInfo, type AuthorizedAccount, type Contact } from '../../core/sharing/account.ts'
import type { ShareBranch } from '../../core/tree/branch.ts'
import { peopleOfCase, type Case } from '../../core/research/cases.ts'
import { DEFAULT_LIMITS, type Checks } from '../../core/research/checks.ts'
import type { ClaudeLink, ClaudeTreeAccess } from '../../core/proposals/claude-link.ts'
import type { Pair } from '../../core/merge/duplicates.ts'
import type { Journal } from '../../core/research/journal.ts'
import { lifespan } from '../../core/dates/lifespan.ts'
import { displayName, HIDDEN_NAME } from '../../core/text/names.ts'
import { citationsIn, type CitedPerson } from '../../core/research/recurring.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import { isOwner, type Download, type Share } from '../../core/sharing/sharing.ts'
import type { ImportPreview, ImportReport, PersonSummary, TreeSummary } from '../../core/tree/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import { accounts, cases, checkExceptions, checkLimits, changes, claudeTokens, claudeTokenTrees, downloads, duplicateExceptions, events, exemptions, imports, individuals, names, personLinks, readings, records, sessions, settings, shares, trees, treeSnapshots, users } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import type { Shields } from './shields.ts'

type Reader = Pick<AppDatabase, 'select'>

/** Branche d'un partage. Sans personne de départ, elle reste une branche, vide : le partage ne s'élargit jamais. */
export const branchIn = ({ branchKind, branchPersonId }: Pick<typeof shares.$inferSelect, 'branchKind' | 'branchPersonId'>): ShareBranch | null =>
  branchKind === null ? null : { kind: branchKind, personId: branchPersonId ?? 0 }

/**
 * Premier compte de l'application, le même avec ou sans connexion : ses arbres
 * le suivent si la base passe de son ordinateur au serveur.
 */
export const OWNER_ID = 'local'

export const SETTINGS = {
  /** Adresse du premier compte, celui des arbres d'avant la connexion. */
  firstOwner: 'configured-owner-email',
  /** Adresses d'OWNER_EMAIL au dernier démarrage, séparées par des virgules. */
  owners: 'owner-emails',
  /** Adresses ajoutées dans l'application par le propriétaire, séparées par des virgules. */
  addedOwners: 'added-owner-emails',
  contactName: 'contact-name',
  contactEmail: 'contact-email',
}

const DOWNLOADS_SHOWN = 100
const PEOPLE_PAGE = 500

export function readCounts(db: AppDatabase, { treeId }: TreeScope): ImportPreview['before'] {
  const rows = db
    .select({ kind: records.kind, total: count() })
    .from(records)
    .where(eq(records.treeId, treeId))
    .groupBy(records.kind)
    .all()
  const of = (kind: string) => rows.find((row) => row.kind === kind)?.total ?? 0
  return { individuals: of('INDI'), families: of('FAM'), sources: of('SOUR'), media: of('OBJE') }
}

/** Noms et années de ces personnes, sans masquage : c'est à l'appelant de n'en demander que de visibles. */
export function readPeople(db: Reader, scope: TreeScope, ids: readonly number[]): PersonSummary[] {
  const { treeId } = scope
  if (ids.length === 0) return []
  if (ids.length > PEOPLE_PAGE) return [...readPeople(db, scope, ids.slice(0, PEOPLE_PAGE)), ...readPeople(db, scope, ids.slice(PEOPLE_PAGE))]
  const known = db
    .select({ id: names.individualId, given: names.given, surname: names.surname })
    .from(names)
    .where(and(eq(names.treeId, treeId), inArray(names.individualId, [...ids]), eq(names.position, 0)))
    .all()
  const dates = db
    .select({ id: events.recordId, tag: events.tag, date: events.dateRaw })
    .from(events)
    .where(and(eq(events.treeId, treeId), inArray(events.recordId, [...ids]), inArray(events.tag, ['BIRT', 'DEAT'])))
    .orderBy(asc(events.position))
    .all()
  return ids.map((id) => {
    const dateOf = (tag: string) => dates.find((row) => row.id === id && row.tag === tag && row.date)?.date ?? undefined
    return { id, name: displayName(known.find((row) => row.id === id)), life: lifespan(dateOf('BIRT'), dateOf('DEAT')) }
  })
}

export const readPerson = (db: AppDatabase, scope: TreeScope, id: number): PersonSummary | undefined =>
  hasIndividual(db, scope, id) ? readPeople(db, scope, [id])[0] : undefined

export function hasIndividual(db: Pick<AppDatabase, 'select'>, { treeId }: TreeScope, id: number): boolean {
  return db.select({ id: individuals.id }).from(individuals).where(and(eq(individuals.treeId, treeId), eq(individuals.id, id))).get() !== undefined
}

/** Le dernier import, celui en place. */
export function readCurrentImport(db: Pick<AppDatabase, 'select'>, { treeId }: TreeScope) {
  return db.select().from(imports).where(eq(imports.treeId, treeId)).orderBy(desc(imports.id)).limit(1).get()
}

/** Change dès que le contenu d'un arbre change : import, modification d'une fiche ou annulation. */
export function readVersion(db: Pick<AppDatabase, 'select'>, scope: TreeScope): string | undefined {
  const importId = db.select({ id: imports.id }).from(imports).where(eq(imports.treeId, scope.treeId)).orderBy(desc(imports.id)).limit(1).get()?.id
  if (importId === undefined) return undefined
  const last = db.select({ id: changes.id }).from(changes).where(eq(changes.treeId, scope.treeId)).orderBy(desc(changes.id)).limit(1).get()
  return `${importId}.${last?.id ?? 0}`
}

export const readReport = (db: AppDatabase, scope: TreeScope): ImportReport | undefined =>
  readCurrentImport(db, scope)?.report

/** État d'avant le dernier réimport, si l'on peut y revenir. */
function readPrevious(db: AppDatabase, { treeId }: TreeScope, currentId: number): TreeSummary['previous'] {
  const found = db.select({ fileName: imports.fileName, importedAt: imports.createdAt }).from(treeSnapshots)
    .innerJoin(imports, eq(imports.id, treeSnapshots.importId)).where(eq(treeSnapshots.treeId, treeId)).get()
  const edits = db.select({ total: count() }).from(changes).where(and(eq(changes.treeId, treeId), eq(changes.importId, currentId))).get()?.total ?? 0
  return found ? { ...found, edits } : null
}

/** Contenu de la branche ouverte à un invité. Le reste de l'arbre ne se devine pas à son nombre de fiches. */
function countShown(db: AppDatabase, { treeId }: TreeScope, { branch, documents, media }: Shield): ImportPreview['before'] {
  const sources = db.select({ id: records.id }).from(records).where(and(eq(records.treeId, treeId), eq(records.kind, 'SOUR'))).all()
  return { individuals: branch!.people.size, families: branch!.families.size, sources: sources.filter(({ id }) => documents.has(id)).length, media: media.size }
}

export function readTree(db: AppDatabase, scope: TreeScope, shields: Shields): Omit<TreeSummary, 'job' | 'proposals'> {
  const tree = db.select().from(trees).where(eq(trees.id, scope.treeId)).get()
  if (!tree) throw new Error('Arbre supprimé pendant la lecture')
  const current = readCurrentImport(db, scope)
  const { role, seesLiving, canDownload, branch } = scope
  const shield = shields.of(db, scope)
  // Une branche se lit à partir de la personne qui la porte : l'individu racine peut être en dehors.
  const rootId = !branch ? tree.rootId : shield?.branch?.people.has(branch.personId) ? branch.personId : null
  return {
    id: tree.id,
    name: tree.name,
    color: tree.color,
    status: tree.status,
    access: { role, seesLiving, canDownload, ...(branch && { branch }) },
    root: rootId === null ? null : shield?.hidden.has(rootId) ? { id: rootId, name: HIDDEN_NAME, life: '' } : (readPerson(db, scope, rootId) ?? null),
    import: current
      ? { fileName: isOwner(scope) ? current.fileName : '', importedAt: current.createdAt, ...(shield?.branch ? countShown(db, scope, shield) : readCounts(db, scope)) }
      : null,
    previous: current && isOwner(scope) ? readPrevious(db, scope, current.id) : null,
    version: readVersion(db, scope) ?? '',
  }
}

export const readRootId = (db: Pick<AppDatabase, 'select'>, { treeId }: TreeScope): number | null =>
  db.select({ rootId: trees.rootId }).from(trees).where(eq(trees.id, treeId)).get()?.rootId ?? null

/** Journal de recherche. Il est privé : seule la route du propriétaire le donne. */
export function readJournal(db: AppDatabase, { treeId }: TreeScope): Journal {
  const rows = db.select({
    id: readings.id, kinds: readings.kinds, place: readings.place, from: readings.from, to: readings.to, repository: readings.repository, callNumber: readings.callNumber, register: readings.register,
    views: readings.views, link: readings.link, result: readings.result, note: readings.note, personIds: readings.personIds, readOn: readings.readOn,
  }).from(readings).where(eq(readings.treeId, treeId)).orderBy(desc(readings.readOn), desc(readings.id)).all()
  const acts = db.select({ at: records.createdAt }).from(records)
    .where(and(eq(records.treeId, treeId), eq(records.kind, 'SOUR'), eq(records.status, 'official'), ne(records.origin, 'import'))).orderBy(asc(records.createdAt)).all()
  return { readings: rows, foundAt: acts.map(({ at }) => at) }
}

const CASE_FIELDS = {
  id: cases.id, question: cases.question, state: cases.state, note: cases.note, personIds: cases.personIds, hypotheses: cases.hypotheses, clues: cases.clues, revision: cases.revision, updatedAt: cases.updatedAt,
}
/** Dossiers d'énigme, le dernier travaillé d'abord. */
export const readCases = (db: Reader, { treeId }: TreeScope): Case[] =>
  db.select(CASE_FIELDS).from(cases).where(eq(cases.treeId, treeId)).orderBy(desc(cases.updatedAt), desc(cases.id)).all()
export const findCase = (db: Reader, { treeId }: TreeScope, id: number): Case | undefined =>
  db.select(CASE_FIELDS).from(cases).where(and(eq(cases.treeId, treeId), eq(cases.id, id))).get()

/** Seuils et exceptions des contrôles de cohérence. Un seuil ajouté depuis à l'appli prend sa valeur de départ. */
export function readChecks(db: Pick<AppDatabase, 'select'>, { treeId }: TreeScope): Checks {
  const own = db.select({ limits: checkLimits.limits }).from(checkLimits).where(eq(checkLimits.treeId, treeId)).get()
  const exceptions = db.select({ rule: checkExceptions.rule, personIds: checkExceptions.personIds, print: checkExceptions.print })
    .from(checkExceptions).where(eq(checkExceptions.treeId, treeId)).orderBy(asc(checkExceptions.createdAt)).all()
  return { limits: { ...DEFAULT_LIMITS, ...own?.limits }, exceptions }
}

/** Paires que l'utilisateur a jugées différentes. */
export const readDistinct = (db: Pick<AppDatabase, 'select'>, { treeId }: TreeScope): Pair[] =>
  db.select({ firstId: duplicateExceptions.firstId, secondId: duplicateExceptions.secondId }).from(duplicateExceptions)
    .where(eq(duplicateExceptions.treeId, treeId)).orderBy(asc(duplicateExceptions.firstId), asc(duplicateExceptions.secondId)).all().map(({ firstId, secondId }) => [firstId, secondId])

/** Personnes citées par le journal de recherche, un dossier d'énigme, une incohérence jugée normale, une paire jugée différente ou un lien avec un autre arbre. */
export const readSoughtIds = (db: AppDatabase, scope: TreeScope): number[] => [
  ...db.select({ ids: readings.personIds }).from(readings).where(eq(readings.treeId, scope.treeId)).all().flatMap(({ ids }) => ids),
  ...readCases(db, scope).flatMap(peopleOfCase),
  ...readChecks(db, scope).exceptions.flatMap(({ personIds }) => personIds),
  ...readDistinct(db, scope).flat(),
  ...db.selectDistinct({ id: personLinks.personId }).from(personLinks).where(eq(personLinks.treeId, scope.treeId)).all().map(({ id }) => id),
]

/** Témoins, parrains et voisins de tous les actes d'un arbre. Sans `shield`, rien n'y est masqué : réservé au propriétaire. */
export function readCitations(db: AppDatabase, { treeId }: TreeScope, shield?: Shield): CitedPerson[] {
  const ids = new Map(db.select({ id: records.id, xref: records.xref }).from(records).where(and(eq(records.treeId, treeId), eq(records.kind, 'INDI'))).all().map(({ id, xref }) => [xref, id]))
  return db.select({ id: records.id, structure: records.structure }).from(records)
    .where(and(eq(records.treeId, treeId), inArray(records.kind, ['INDI', 'FAM']), like(records.structure, '%"ASSO"%'))).orderBy(asc(records.position)).all()
    .flatMap(({ id, structure }) => (shield?.hidden.has(id) || shield?.hiddenFamilies.has(id) ? [] : citationsIn(shield?.clean(structure, id) ?? structure, id, (xref) => ids.get(xref))))
}

/** Personnes dont une information est ignorée. */
export const readMarkedIds = (db: AppDatabase, { treeId }: TreeScope): number[] =>
  db.selectDistinct({ id: exemptions.individualId }).from(exemptions).where(eq(exemptions.treeId, treeId)).all().map(({ id }) => id)

/** Change dès qu'une information est ignorée ou de nouveau signalée. */
export const readMarksPrint = (db: AppDatabase, { treeId }: TreeScope): string =>
  db.select({ id: exemptions.individualId, field: exemptions.field }).from(exemptions).where(eq(exemptions.treeId, treeId))
    .orderBy(asc(exemptions.individualId), asc(exemptions.field)).all().map(({ id, field }) => `${id}.${field}`).join()

/** Connexions de Claude d'un compte, dans l'ordre de leur création. */
export function readClaudeLinks(db: AppDatabase, userId: string, now = Date.now()): ClaudeLink[] {
  const links = db.select().from(claudeTokens).where(and(eq(claudeTokens.userId, userId), gt(claudeTokens.expiresAt, now))).orderBy(asc(claudeTokens.createdAt), asc(claudeTokens.id)).all()
  return links.map(({ id, name, createdAt, expiresAt, lastUsedAt }) => ({ id, name, createdAt, expiresAt, lastUsedAt, trees: readClaudeTrees(db, id) }))
}
export const readClaudeLinkName = (db: AppDatabase, tokenId: string): string => db.select({ name: claudeTokens.name }).from(claudeTokens).where(eq(claudeTokens.id, tokenId)).get()?.name ?? ''
export const readClaudeTrees = (db: AppDatabase, tokenId: string): ClaudeTreeAccess[] =>
  db.select({ treeId: claudeTokenTrees.treeId, seesLiving: claudeTokenTrees.seesLiving }).from(claudeTokenTrees).where(eq(claudeTokenTrees.tokenId, tokenId)).orderBy(asc(claudeTokenTrees.treeId)).all()

/** Invités d'un arbre, dans l'ordre des invitations. */
export function readShares(db: AppDatabase, { treeId }: TreeScope, now = Date.now()): Share[] {
  const rows = db
    .select({ userId: shares.userId, email: users.email, role: shares.role, seesLiving: shares.seesLiving, canDownload: shares.canDownload, branchKind: shares.branchKind, branchPersonId: shares.branchPersonId, expiresAt: shares.expiresAt, account: accounts.id })
    .from(shares)
    .innerJoin(users, eq(users.id, shares.userId))
    .leftJoin(accounts, eq(accounts.userId, shares.userId))
    .where(eq(shares.treeId, treeId))
    .orderBy(asc(shares.createdAt), asc(users.email))
    .all()
  return rows.map(({ account, email, branchKind, branchPersonId, ...share }) => ({ ...share, branch: branchIn({ branchKind, branchPersonId }), email: email ?? '', state: account ? 'active' : share.expiresAt > now ? 'pending' : 'expired' }))
}

/** Fichiers que les invités ont emportés, le plus récent d'abord. */
export const readDownloads = (db: AppDatabase, { treeId }: TreeScope): Download[] =>
  db
    .select({ id: downloads.id, email: users.email, format: downloads.format, isBranch: downloads.isBranch, seesLiving: downloads.seesLiving, at: downloads.createdAt })
    .from(downloads)
    .innerJoin(users, eq(users.id, downloads.userId))
    .where(eq(downloads.treeId, treeId))
    .orderBy(desc(downloads.id))
    .limit(DOWNLOADS_SHOWN)
    .all()

/** Vrai si une invitation est encore ouverte pour cet utilisateur. */
export const hasOpenInvitation = (db: AppDatabase, userId: string, now = Date.now()): boolean =>
  db.select({ treeId: shares.treeId }).from(shares).where(and(eq(shares.userId, userId), gt(shares.expiresAt, now))).get() !== undefined

export const hasGoogleAccount = (db: AppDatabase, userId: string): boolean =>
  db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, userId)).get() !== undefined

const readEmails = (db: Pick<AppDatabase, 'select'>, key: string): string[] =>
  db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value.split(',').filter(Boolean) ?? []
export const readAddedOwners = (db: Pick<AppDatabase, 'select'>) => readEmails(db, SETTINGS.addedOwners)

/** Adresses qui ont leur propre espace : celles du serveur, puis celles ajoutées dans l'application. */
export const readOwnerEmails = (db: Pick<AppDatabase, 'select'>): string[] => [...new Set([...readEmails(db, SETTINGS.owners), ...readAddedOwners(db)])]

const isListed = (db: Pick<AppDatabase, 'select'>, userId: string, emails: readonly string[]): boolean => {
  if (userId === OWNER_ID) return true
  const email = db.select({ email: users.email }).from(users).where(eq(users.id, userId)).get()?.email
  return !!email && emails.includes(email)
}
/** Vrai si cette personne a son propre espace : elle crée des arbres et invite. Faux pour un simple invité. */
export const hasOwnSpace = (db: Pick<AppDatabase, 'select'>, userId: string): boolean => isListed(db, userId, readOwnerEmails(db))
/** Vrai si son adresse est réglée sur le serveur : elle seule autorise d'autres comptes et règle le contact public. */
export const isAdmin = (db: Pick<AppDatabase, 'select'>, userId: string): boolean => isListed(db, userId, readEmails(db, SETTINGS.owners))

export const readAuthorizedAccounts = (db: AppDatabase): AuthorizedAccount[] => {
  const fixed = readEmails(db, SETTINGS.owners)
  return readOwnerEmails(db).map((email) => ({ email, isRemovable: !fixed.includes(email) }))
}

export const readUserByEmail = (db: Pick<AppDatabase, 'select'>, email: string) =>
  db.select({ id: users.id }).from(users).where(eq(users.email, email)).get()

/** Responsable affiché sur la page publique de confidentialité. Vide tant que le propriétaire ne l'a pas rempli. */
export function readContact(db: AppDatabase): Contact {
  const rows = db.select().from(settings).where(inArray(settings.key, [SETTINGS.contactName, SETTINGS.contactEmail])).all()
  const of = (key: string) => rows.find((row) => row.key === key)?.value ?? ''
  return { name: of(SETTINGS.contactName), email: of(SETTINGS.contactEmail) }
}

/** Compte et appareils connectés. Les jetons de session ne sortent jamais du serveur. */
export function readAccount(db: AppDatabase, userId: string, sessionId: string): Pick<AccountInfo, 'email' | 'devices'> {
  const user = db.select({ email: users.email }).from(users).where(eq(users.id, userId)).get()
  const rows = db
    .select({ id: sessions.id, userAgent: sessions.userAgent, createdAt: sessions.createdAt })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())))
    .orderBy(desc(sessions.createdAt))
    .all()
  return {
    email: user?.email ?? '',
    devices: rows.map(({ id, userAgent, createdAt }) => ({
      id, label: describeDevice(userAgent ?? ''), signedInAt: createdAt.getTime(), isCurrent: id === sessionId,
    })),
  }
}
