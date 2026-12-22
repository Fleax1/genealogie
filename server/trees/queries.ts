import { and, asc, count, desc, eq, gt, inArray } from 'drizzle-orm'
import { describeDevice, type AccountInfo, type AuthorizedAccount, type Contact } from '../../core/account.ts'
import { lifespan } from '../../core/lifespan.ts'
import { displayName, HIDDEN_NAME } from '../../core/names.ts'
import type { MatchableRecord, MatchableTree } from '../../core/reimport.ts'
import { isOwner, type Share } from '../../core/sharing.ts'
import type { ImportPreview, ImportReport, PersonSummary, TreeSummary } from '../../core/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import { accounts, changes, events, exemptions, familyMembers, imports, individuals, names, records, sessions, settings, shares, trees, users } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import type { Shields } from './shields.ts'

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

function readPeople(db: AppDatabase, { treeId }: TreeScope, ids: readonly number[]): PersonSummary[] {
  if (ids.length === 0) return []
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

export function readTree(db: AppDatabase, scope: TreeScope, shields: Shields): Omit<TreeSummary, 'job'> {
  const tree = db.select().from(trees).where(eq(trees.id, scope.treeId)).get()
  if (!tree) throw new Error('Arbre supprimé pendant la lecture')
  const current = readCurrentImport(db, scope)
  const { role, seesLiving } = scope
  const isRootHidden = tree.rootId !== null && shields.of(db, scope)?.living.has(tree.rootId)
  return {
    id: tree.id,
    name: tree.name,
    color: tree.color,
    status: tree.status,
    access: { role, seesLiving },
    root: isRootHidden ? { id: tree.rootId!, name: HIDDEN_NAME, life: '' } : (tree.rootId !== null && readPerson(db, scope, tree.rootId)) || null,
    import: current
      ? { fileName: isOwner(scope) ? current.fileName : '', importedAt: current.createdAt, ...readCounts(db, scope) }
      : null,
    version: readVersion(db, scope) ?? '',
  }
}

export const readRootId = (db: AppDatabase, { treeId }: TreeScope): number | null =>
  db.select({ rootId: trees.rootId }).from(trees).where(eq(trees.id, treeId)).get()?.rootId ?? null

/** Personnes qui portent un marquage « sans objet ». */
export const readMarkedIds = (db: AppDatabase, { treeId }: TreeScope): number[] =>
  db.selectDistinct({ id: exemptions.individualId }).from(exemptions).where(eq(exemptions.treeId, treeId)).all().map(({ id }) => id)

/** Dossiers des imports, du plus récent au plus ancien. */
export const readImportFolders = (db: AppDatabase, { treeId }: TreeScope): string[] =>
  db
    .select({ folder: imports.folder })
    .from(imports)
    .where(eq(imports.treeId, treeId))
    .orderBy(desc(imports.id))
    .all()
    .map(({ folder }) => folder)

/** Dossiers de tous les arbres, tous propriétaires confondus. Pour le ménage au démarrage, jamais pour une réponse. */
export function readAllImportFolders(db: AppDatabase): Map<number, string[]> {
  const rows = db.select({ treeId: imports.treeId, folder: imports.folder }).from(imports).orderBy(desc(imports.id)).all()
  const byTree = new Map<number, string[]>()
  for (const { treeId, folder } of rows) byTree.set(treeId, [...(byTree.get(treeId) ?? []), folder])
  return byTree
}

/** L'arbre en place, sous la forme que compare core/reimport.ts. Les clés sont les identifiants internes. */
export function readMatchable(db: AppDatabase, { treeId }: TreeScope): { tree: MatchableTree; records: MatchableRecord[] } {
  const allRecords = db
    .select({ id: records.id, kind: records.kind, xref: records.xref })
    .from(records)
    .where(eq(records.treeId, treeId))
    .orderBy(asc(records.position))
    .all()
  const sexes = new Map(
    db.select().from(individuals).where(eq(individuals.treeId, treeId)).all().map(({ id, sex }) => [id, sex]),
  )
  const group = <T>(rows: readonly T[], idOf: (row: T) => number) => Map.groupBy(rows, idOf)
  const namesOf = group(
    db.select().from(names).where(eq(names.treeId, treeId)).orderBy(asc(names.position)).all(),
    (row) => row.individualId,
  )
  const eventsOf = group(
    db
      .select({ recordId: events.recordId, tag: events.tag, dateMin: events.dateMin, dateMax: events.dateMax })
      .from(events)
      .where(eq(events.treeId, treeId))
      .orderBy(asc(events.position))
      .all(),
    (row) => row.recordId,
  )
  const members = db
    .select()
    .from(familyMembers)
    .where(eq(familyMembers.treeId, treeId))
    .orderBy(asc(familyMembers.position))
    .all()
  const membersOf = group(members, (row) => row.familyId)

  const people = allRecords.filter(({ kind }) => kind === 'INDI')
  return {
    tree: {
      individuals: people.map(({ id, xref }) => ({
        key: String(id),
        ...(xref && { xref }),
        ...(sexes.get(id) && { sex: sexes.get(id)! }),
        names: (namesOf.get(id) ?? []).map(({ raw, given, surname, key }) => ({ raw, given, surname, key })),
        events: (eventsOf.get(id) ?? []).map(({ tag, dateMin, dateMax }) => ({
          tag,
          ...(dateMin !== null && { dateMin }),
          ...(dateMax !== null && { dateMax }),
        })),
      })),
      links: members.map(({ familyId, individualId, role }) => ({
        family: String(familyId),
        individual: String(individualId),
        role,
      })),
    },
    records: allRecords
      .filter(({ kind }) => kind !== 'INDI')
      .map(({ id, kind, xref }) => {
        const family = membersOf.get(id) ?? []
        const withRole = (role: string) => family.filter((one) => one.role === role).map((one) => String(one.individualId))
        return {
          key: String(id),
          kind,
          ...(xref && { xref }),
          ...(kind === 'FAM' && { partners: withRole('partner'), children: withRole('child') }),
        }
      }),
  }
}

/** Invités d'un arbre, dans l'ordre des invitations. */
export function readShares(db: AppDatabase, { treeId }: TreeScope, now = Date.now()): Share[] {
  const rows = db
    .select({ userId: shares.userId, email: users.email, role: shares.role, seesLiving: shares.seesLiving, expiresAt: shares.expiresAt, account: accounts.id })
    .from(shares)
    .innerJoin(users, eq(users.id, shares.userId))
    .leftJoin(accounts, eq(accounts.userId, shares.userId))
    .where(eq(shares.treeId, treeId))
    .orderBy(asc(shares.createdAt), asc(users.email))
    .all()
  return rows.map(({ account, email, ...share }) => ({ ...share, email: email ?? '', state: account ? 'active' : share.expiresAt > now ? 'pending' : 'expired' }))
}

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
