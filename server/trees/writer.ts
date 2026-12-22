import { randomUUID } from 'node:crypto'
import { and, eq, isNotNull, lte, ne, notExists, sql } from 'drizzle-orm'
import type { Contact } from '../../core/account.ts'
import type { UnreadableLine } from '../../core/gedcom/model.ts'
import type { ProjectedTree } from '../../core/gedcom/project.ts'
import type { MissingField } from '../../core/missing.ts'
import { INVITATION_DAYS, type ShareInput } from '../../core/sharing.ts'
import type { ImportReport, TreeInput } from '../../core/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import {
  accounts,
  associations,
  events,
  exemptions,
  familyMembers,
  imports,
  individuals,
  mediaFiles,
  names,
  records,
  sessions,
  settings,
  shares,
  trees,
  unreadableLines,
  users,
  verifications,
} from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { hasIndividual, readUserByEmail, SETTINGS } from './queries.ts'

const DAY = 24 * 3600 * 1000

/**
 * Service d'écriture unique : aucune autre partie de l'application ne modifie
 * la base, un test le vérifie. Il enregistre l'auteur, l'origine et le statut.
 */

/**
 * Compte du propriétaire de l'application, le même avec ou sans connexion :
 * ses arbres le suivent si la base passe de son ordinateur au serveur.
 */
export const OWNER_ID = 'local'

type Writer = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'delete'>

const saveSetting = (tx: Writer, key: string, value: string) =>
  tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run()

/**
 * Prépare le compte du propriétaire. `email` est l'adresse réglée sur le serveur : elle ne s'applique que si elle a
 * changé depuis la dernière fois. Le propriétaire peut ainsi changer de compte Google dans l'application, et garder
 * ce réglage comme recours.
 */
export function ensureOwner(db: AppDatabase, email?: string): string {
  db.transaction(
    (tx) => {
      const now = new Date()
      tx.insert(users).values({ id: OWNER_ID, name: 'Propriétaire', createdAt: now }).onConflictDoNothing().run()
      if (email === undefined) return
      const applied = tx.select({ value: settings.value }).from(settings).where(eq(settings.key, SETTINGS.configuredOwner)).get()
      if (applied?.value === email) return
      saveSetting(tx, SETTINGS.configuredOwner, email)
      const current = tx.select({ email: users.email }).from(users).where(eq(users.id, OWNER_ID)).get()
      if (current?.email === email) return
      // Changer l'adresse autorisée retire l'accès de l'ancien compte Google et de ses appareils.
      tx.delete(accounts).where(eq(accounts.userId, OWNER_ID)).run()
      tx.delete(sessions).where(eq(sessions.userId, OWNER_ID)).run()
      // Un invité qui portait cette adresse devient le propriétaire.
      const guest = readUserByEmail(tx, email)
      if (guest) forgetGuest(tx, guest.id)
      tx.update(users).set({ email, emailVerified: true, updatedAt: now }).where(eq(users.id, OWNER_ID)).run()
    },
    { behavior: 'immediate' },
  )
  return OWNER_ID
}

/** Efface un invité, ses accès et ses appareils. S'il a modifié un arbre, sa ligne reste, sans son adresse. */
function forgetGuest(tx: Writer, userId: string): void {
  tx.delete(shares).where(eq(shares.userId, userId)).run()
  tx.delete(sessions).where(eq(sessions.userId, userId)).run()
  tx.delete(accounts).where(eq(accounts.userId, userId)).run()
  try {
    tx.delete(users).where(eq(users.id, userId)).run()
  } catch (error) {
    const { code, cause } = error as { code?: string; cause?: { code?: string } }
    if ((code ?? cause?.code) !== 'SQLITE_CONSTRAINT_FOREIGNKEY') throw error
    tx.update(users).set({ email: null, emailVerified: false, name: 'Ancien invité', updatedAt: new Date() }).where(eq(users.id, userId)).run()
  }
}

/** Un invité qui n'a plus aucun arbre perd son compte : il ne peut plus se connecter. */
function forgetGuestsWithoutTree(tx: Writer): void {
  const rows = tx.select({ id: users.id }).from(users)
    .where(and(ne(users.id, OWNER_ID), isNotNull(users.email), notExists(tx.select({ one: sql`1` }).from(shares).where(eq(shares.userId, users.id)))))
    .all()
  for (const { id } of rows) forgetGuest(tx, id)
}

/** Ouvre un arbre à une adresse, ou change son accès s'il existe. Faux si c'est celle du propriétaire. */
export function inviteGuest(db: AppDatabase, { treeId }: TreeScope, email: string, { role, seesLiving }: ShareInput): boolean {
  return db.transaction(
    (tx) => {
      const now = Date.now()
      const isOwners = tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, OWNER_ID), eq(accounts.email, email))).get()
      const known = readUserByEmail(tx, email)
      if (isOwners || known?.id === OWNER_ID) return false
      const userId = known?.id ?? randomUUID()
      // Le compte existe d'avance, comme celui du propriétaire : personne ne peut en créer un en se connectant.
      if (!known) tx.insert(users).values({ id: userId, name: 'Invité', email, emailVerified: true, createdAt: new Date(now) }).run()
      const access = { role, seesLiving, expiresAt: now + INVITATION_DAYS * DAY }
      tx.insert(shares).values({ treeId, userId, ...access, createdAt: now }).onConflictDoUpdate({ target: [shares.treeId, shares.userId], set: access }).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Faux si cette personne n'a pas accès à l'arbre. */
export function changeShare(db: AppDatabase, { treeId }: TreeScope, userId: string, change: Partial<ShareInput>): boolean {
  return db.update(shares).set(change).where(and(eq(shares.treeId, treeId), eq(shares.userId, userId))).run().changes > 0
}

/** Retire un accès, avec effet immédiat. Sert aussi à l'invité qui quitte l'arbre. */
export function removeShare(db: AppDatabase, { treeId }: TreeScope, userId: string): boolean {
  return db.transaction(
    (tx) => {
      const isDone = tx.delete(shares).where(and(eq(shares.treeId, treeId), eq(shares.userId, userId))).run().changes > 0
      forgetGuestsWithoutTree(tx)
      return isDone
    },
    { behavior: 'immediate' },
  )
}

/** Supprime le compte d'un invité, à sa demande. */
export function deleteGuest(db: AppDatabase, userId: string): void {
  if (userId === OWNER_ID) throw new Error('Le compte du propriétaire ne se supprime pas')
  db.transaction((tx) => forgetGuest(tx, userId), { behavior: 'immediate' })
}

/** Retire un compte Google du propriétaire et déconnecte ses autres appareils. Faux si c'est le dernier : il resterait dehors. */
export function removeOwnerAccount(db: AppDatabase, accountId: string, sessionId: string): boolean {
  return db.transaction(
    (tx) => {
      const own = tx.select({ id: accounts.id, email: accounts.email }).from(accounts).where(eq(accounts.userId, OWNER_ID)).all()
      const [next] = own.filter(({ id }) => id !== accountId)
      if (!next?.email || !own.some(({ id }) => id === accountId)) return false
      tx.delete(accounts).where(and(eq(accounts.userId, OWNER_ID), eq(accounts.id, accountId))).run()
      tx.delete(sessions).where(and(eq(sessions.userId, OWNER_ID), ne(sessions.id, sessionId))).run()
      tx.update(users).set({ email: next.email, updatedAt: new Date() }).where(eq(users.id, OWNER_ID)).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

export function saveContact(db: AppDatabase, { name, email }: Contact): void {
  db.transaction(
    (tx) => {
      saveSetting(tx, SETTINGS.contactName, name)
      saveSetting(tx, SETTINGS.contactEmail, email)
    },
    { behavior: 'immediate' },
  )
}

/** Efface les invitations restées sans réponse et les connexions terminées. */
export function forgetExpired(db: AppDatabase, now = Date.now()): void {
  db.transaction(
    (tx) => {
      const hasAccount = tx.select({ one: sql`1` }).from(accounts).where(eq(accounts.userId, shares.userId))
      tx.delete(shares).where(and(lte(shares.expiresAt, now), notExists(hasAccount))).run()
      forgetGuestsWithoutTree(tx)
      tx.delete(sessions).where(lte(sessions.expiresAt, new Date(now))).run()
      tx.delete(verifications).where(lte(verifications.expiresAt, new Date(now))).run()
    },
    { behavior: 'immediate' },
  )
}

/** Déconnecte un appareil du compte, ou tous les autres que celui en cours. Faux si rien ne correspond. */
export function revokeSessions(db: AppDatabase, userId: string, target: { id: string } | { except: string }): boolean {
  const which = 'id' in target ? eq(sessions.id, target.id) : ne(sessions.id, target.except)
  return db.delete(sessions).where(and(eq(sessions.userId, userId), which)).run().changes > 0
}

/** Enregistre un lien de secours du propriétaire. Un nouveau lien annule les précédents. */
export function saveEmergencyLink(db: AppDatabase, identifier: string, expiresAt: Date): void {
  db.transaction(
    (tx) => {
      const now = new Date()
      tx.delete(verifications).where(eq(verifications.value, OWNER_ID)).run()
      tx.insert(verifications)
        .values({ id: randomUUID(), identifier, value: OWNER_ID, expiresAt, createdAt: now, updatedAt: now })
        .run()
    },
    { behavior: 'immediate' },
  )
}

/** Retire d'une copie de la base ce qui permettrait de se connecter. */
export function forgetSessions(db: AppDatabase): void {
  db.$client.pragma('secure_delete = ON')
  db.delete(sessions).run()
  db.delete(verifications).run()
}

export function createTree(db: AppDatabase, userId: string, input: TreeInput): number {
  const now = Date.now()
  const { id } = db
    .insert(trees)
    .values({ ...input, ownerId: userId, createdAt: now, updatedAt: now, updatedBy: userId })
    .returning({ id: trees.id })
    .get()
  return id
}

export type TreeChange = Partial<TreeInput & { rootId: number }>

/** Faux si la racine demandée n'est pas dans cet arbre. Rien n'est alors modifié. */
export function updateTree(db: AppDatabase, scope: TreeScope, change: TreeChange): boolean {
  return db.transaction(
    (tx) => {
      if (change.rootId !== undefined && !hasIndividual(tx, scope, change.rootId)) return false
      tx.update(trees)
        .set({ ...change, updatedAt: Date.now(), updatedBy: scope.userId })
        .where(eq(trees.id, scope.treeId))
        .run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Efface l'arbre et tout ce qui porte son identifiant. */
export function deleteTree(db: AppDatabase, scope: TreeScope): void {
  db.transaction(
    (tx) => {
      tx.delete(trees).where(and(eq(trees.id, scope.treeId), eq(trees.ownerId, scope.userId))).run()
      forgetGuestsWithoutTree(tx)
    },
    { behavior: 'immediate' },
  )
}

/** Marque une information « sans objet », ou retire la marque. Faux si la personne n'est pas dans cet arbre. */
export function markField(db: AppDatabase, scope: TreeScope, individualId: number, field: MissingField, isMarked: boolean): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      if (!hasIndividual(tx, scope, individualId)) return false
      if (isMarked) {
        tx.insert(exemptions)
          .values({ treeId, individualId, field, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() })
          .onConflictDoNothing()
          .run()
      } else {
        tx.delete(exemptions)
          .where(and(eq(exemptions.treeId, treeId), eq(exemptions.individualId, individualId), eq(exemptions.field, field)))
          .run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}

export interface StoredMedia {
  storedName: string
  size: number
}

export interface TreeContent {
  tree: ProjectedTree
  unreadable: readonly UnreadableLine[]
  /** Identifiant interne à reprendre, par clé d'enregistrement. */
  keptIds: ReadonlyMap<string, number>
  rootId: number | null
  /** Fichiers extraits, par nom d'entrée dans l'archive. */
  media: ReadonlyMap<string, StoredMedia>
  import: { folder: string; fileName: string; fileHash: string; report: ImportReport }
}

/** Remplace tout le contenu d'un arbre, en une seule transaction. */
export function replaceTreeContent(
  db: AppDatabase,
  { treeId, userId }: TreeScope,
  content: TreeContent,
  onProgress: (done: number, total: number) => void = () => {},
): void {
  const { tree, keptIds, media } = content
  const now = Date.now()
  const total = tree.records.length + tree.individuals.length + tree.families.length
  let done = 0
  const advance = () => {
    if (++done % 1000 === 0 || done === total) onProgress(done, total)
  }

  db.transaction(
    (tx) => {
      // Effacées avec les anciennes fiches, elles reviennent sur les personnes retrouvées.
      const marks = tx.select().from(exemptions).where(eq(exemptions.treeId, treeId)).all()
      tx.delete(records).where(eq(records.treeId, treeId)).run()
      tx.delete(unreadableLines).where(eq(unreadableLines.treeId, treeId)).run()

      const value = sql.placeholder
      const insertRecord = tx
        .insert(records)
        .values({
          id: value('id'), treeId, kind: value('kind'), xref: value('xref'), position: value('position'),
          structure: value('structure'), authorId: userId, origin: 'import', status: 'official', createdAt: now,
        })
        .prepare()
      const insertIndividual = tx.insert(individuals).values({ treeId, id: value('id'), sex: value('sex') }).prepare()
      const insertName = tx
        .insert(names)
        .values({
          treeId, individualId: value('individualId'), position: value('position'), type: value('type'), raw: value('raw'),
          given: value('given'), surname: value('surname'), key: value('key'),
        })
        .prepare()
      const insertEvent = tx
        .insert(events)
        .values({
          treeId, recordId: value('recordId'), position: value('position'), tag: value('tag'), type: value('type'),
          value: value('value'), valueKey: value('valueKey'), dateRaw: value('dateRaw'), datePhrase: value('datePhrase'),
          dateKind: value('dateKind'), dateMin: value('dateMin'), dateMax: value('dateMax'),
          placeRaw: value('placeRaw'), place: value('place'), hasProof: value('hasProof'),
        })
        .prepare()
      const insertMember = tx
        .insert(familyMembers)
        .values({
          treeId, familyId: value('familyId'), individualId: value('individualId'), role: value('role'),
          position: value('position'), side: value('side'), pedigree: value('pedigree'),
        })
        .prepare()

      const ids = new Map<string, number>()
      const idOf = (key: string) => {
        const id = ids.get(key)
        if (id === undefined) throw new Error('Lien vers un enregistrement absent')
        return id
      }
      // SQLite ne redonne jamais un numéro déjà servi : un nouvel identifiant ne prend pas la place d'un ancien.
      for (const [position, { key, kind, xref = null, structure }] of tree.records.entries()) {
        const id = keptIds.get(key) ?? null
        const { lastInsertRowid } = insertRecord.run({ id, kind, xref, position, structure })
        ids.set(key, Number(lastInsertRowid))
        advance()
      }

      const saveEvents = (recordId: number, list: ProjectedTree['families'][number]['events']) =>
        list.forEach((event, position) =>
          insertEvent.run({
            recordId, position, tag: event.tag, type: event.type ?? null, value: event.value ?? null,
            valueKey: event.valueKey ?? null, dateRaw: event.dateRaw ?? null, datePhrase: event.datePhrase ?? null,
            dateKind: event.dateKind ?? null, dateMin: event.dateMin ?? null, dateMax: event.dateMax ?? null,
            placeRaw: event.placeRaw ?? null, place: event.place ?? null, hasProof: event.hasProof ?? false,
          }),
        )
      const people = new Set<number>()
      for (const individual of tree.individuals) {
        const id = idOf(individual.key)
        people.add(id)
        insertIndividual.run({ id, sex: individual.sex ?? null })
        individual.names.forEach(({ type = null, raw, given, surname, key }, position) =>
          insertName.run({ individualId: id, position, type, raw, given, surname, key }),
        )
        saveEvents(id, individual.events)
        advance()
      }
      for (const family of tree.families) {
        saveEvents(idOf(family.key), family.events)
        advance()
      }
      tree.links.forEach(({ family, individual, role, side = null, pedigree = null }, position) =>
        insertMember.run({ familyId: idOf(family), individualId: idOf(individual), role, position, side, pedigree }),
      )
      for (const mark of marks) if (people.has(mark.individualId)) tx.insert(exemptions).values(mark).run()
      for (const { record, individual } of tree.associations) {
        tx.insert(associations).values({ treeId, recordId: idOf(record), individualId: idOf(individual) }).run()
      }
      for (const { record, position, path, archivePath } of tree.media) {
        const stored = archivePath === undefined ? undefined : media.get(archivePath)
        const state = archivePath === undefined ? 'external' : stored ? 'stored' : 'missing'
        tx.insert(mediaFiles).values({ treeId, recordId: idOf(record), position, path, state, ...stored }).run()
      }
      for (const { line, text } of content.unreadable) tx.insert(unreadableLines).values({ treeId, line, text }).run()

      tx.insert(imports).values({ treeId, ...content.import, authorId: userId, createdAt: content.import.report.importedAt }).run()
      tx.update(trees).set({ rootId: content.rootId, updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
    },
    { behavior: 'immediate' },
  )
}
