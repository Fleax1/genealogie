import { randomUUID } from 'node:crypto'
import { and, eq, isNotNull, lte, ne, notExists, notInArray, sql } from 'drizzle-orm'
import type { Contact } from '../../../core/sharing/account.ts'
import type { AppDatabase } from '../../db/database.ts'
import { accounts, claudeGrants, claudeTokens, sessions, settings, shares, trees, users, verifications } from '../../db/schema.ts'
import { hasOwnSpace, OWNER_ID, readAddedOwners, readOwnerEmails, readUserByEmail, SETTINGS } from '../queries.ts'
import type { Writer } from './shared.ts'

const saveSetting = (tx: Writer, key: string, value: string) =>
  tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run()

const readSetting = (tx: Writer, key: string) => tx.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value
const ownsTree = (tx: Writer, userId: string) => tx.select({ id: trees.id }).from(trees).where(eq(trees.ownerId, userId)).get() !== undefined

/** Un compte Google ne sert plus à ouvrir cet espace : ses appareils et ses connexions de Claude sont déconnectés. */
function disconnectGoogle(tx: Writer, userId: string): void {
  tx.delete(claudeTokens).where(eq(claudeTokens.userId, userId)).run()
  tx.delete(accounts).where(eq(accounts.userId, userId)).run()
  tx.delete(sessions).where(eq(sessions.userId, userId)).run()
}

/** Prépare l'espace d'une adresse autorisée. Un invité garde son compte, et les arbres partagés avec lui. */
function openSpace(tx: Writer, email: string): void {
  if (readUserByEmail(tx, email)) return
  tx.insert(users).values({ id: randomUUID(), name: 'Propriétaire', email, emailVerified: true, createdAt: new Date() }).run()
}

/** À appeler une fois l'adresse retirée de la liste. Ses arbres restent, et ceux qu'on partage avec elle aussi. */
function closeSpace(tx: Writer, email: string): void {
  const user = readUserByEmail(tx, email)
  if (user) tx.delete(claudeTokens).where(eq(claudeTokens.userId, user.id)).run()
  if (user && !tx.select({ one: sql`1` }).from(shares).where(eq(shares.userId, user.id)).get()) disconnectGoogle(tx, user.id)
  forgetGuestsWithoutTree(tx)
}

/** Donne son propre espace à une adresse. Faux si elle en a déjà un. */
export function authorizeAccount(db: AppDatabase, email: string): boolean {
  return db.transaction(
    (tx) => {
      if (readOwnerEmails(tx).includes(email)) return false
      saveSetting(tx, SETTINGS.addedOwners, [...readAddedOwners(tx), email].join(','))
      openSpace(tx, email)
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Retire une adresse ajoutée dans l'application. Faux si elle n'y est pas, ou si elle est réglée sur le serveur. */
export function withdrawAccount(db: AppDatabase, email: string): boolean {
  return db.transaction(
    (tx) => {
      const added = readAddedOwners(tx)
      if (!added.includes(email)) return false
      saveSetting(tx, SETTINGS.addedOwners, added.filter((one) => one !== email).join(','))
      if (readOwnerEmails(tx).includes(email)) return false
      closeSpace(tx, email)
      return true
    },
    { behavior: 'immediate' },
  )
}

/**
 * Prépare un espace pour chaque adresse réglée sur le serveur, sans jamais mélanger leurs arbres. Le premier compte garde
 * les siens tant que son adresse est dans la liste. Si elle est remplacée par une nouvelle, celle-ci en hérite : c'est le
 * recours quand un compte Google est perdu. Une adresse retirée perd l'accès, mais ses arbres restent.
 */
export function ensureOwners(db: AppDatabase, emails?: readonly string[]): string {
  db.transaction(
    (tx) => {
      const now = new Date()
      tx.insert(users).values({ id: OWNER_ID, name: 'Propriétaire', createdAt: now }).onConflictDoNothing().run()
      if (emails === undefined) return
      const current = tx.select({ email: users.email }).from(users).where(eq(users.id, OWNER_ID)).get()?.email ?? undefined
      const first = readSetting(tx, SETTINGS.firstOwner) ?? current
      const before = readSetting(tx, SETTINGS.owners)?.split(',') ?? (first === undefined ? [] : [first])
      const isFree = (email: string) => {
        const known = readUserByEmail(tx, email)
        return !before.includes(email) && !readAddedOwners(tx).includes(email) && !(known && known.id !== OWNER_ID && ownsTree(tx, known.id))
      }
      const address = first !== undefined && emails.includes(first) ? first : (emails.find(isFree) ?? first)
      if (address !== undefined && address !== current) {
        disconnectGoogle(tx, OWNER_ID)
        // Un invité qui portait cette adresse devient le premier compte.
        const guest = readUserByEmail(tx, address)
        if (guest) forgetGuest(tx, guest.id)
        tx.update(users).set({ email: address, emailVerified: true, updatedAt: now }).where(eq(users.id, OWNER_ID)).run()
      }
      // Une version précédente permettait de relier un second compte Google au premier : il en est séparé.
      const isOther = and(eq(accounts.userId, OWNER_ID), isNotNull(accounts.email), ne(accounts.email, address ?? ''))
      if (tx.delete(accounts).where(isOther).run().changes > 0) tx.delete(sessions).where(eq(sessions.userId, OWNER_ID)).run()

      if (address !== undefined) saveSetting(tx, SETTINGS.firstOwner, address)
      saveSetting(tx, SETTINGS.owners, emails.join(','))
      for (const email of emails) openSpace(tx, email)
      const authorized = readOwnerEmails(tx)
      for (const email of before) if (!authorized.includes(email)) closeSpace(tx, email)
      forgetGuestsWithoutTree(tx)
    },
    { behavior: 'immediate' },
  )
  return OWNER_ID
}

/** Efface un invité, ses accès et ses appareils. S'il a modifié ou téléchargé un arbre, sa ligne reste, sans son adresse. */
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

/** Un invité qui n'a plus aucun arbre perd son compte : il ne peut plus se connecter. Qui a son propre espace le garde. */
export function forgetGuestsWithoutTree(tx: Writer): void {
  const rows = tx.select({ id: users.id }).from(users)
    .where(and(
      ne(users.id, OWNER_ID),
      isNotNull(users.email),
      notInArray(users.email, readOwnerEmails(tx)),
      notExists(tx.select({ one: sql`1` }).from(shares).where(eq(shares.userId, users.id))),
      notExists(tx.select({ one: sql`1` }).from(trees).where(eq(trees.ownerId, users.id))),
    ))
    .all()
  for (const { id } of rows) forgetGuest(tx, id)
}

/** Supprime le compte d'un invité, à sa demande. */
export function deleteGuest(db: AppDatabase, userId: string): void {
  db.transaction(
    (tx) => {
      if (hasOwnSpace(tx, userId) || ownsTree(tx, userId)) throw new Error('Un compte qui a ses propres arbres ne se supprime pas')
      forgetGuest(tx, userId)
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
      tx.delete(claudeTokens).where(lte(claudeTokens.expiresAt, now)).run()
      tx.delete(claudeGrants).where(lte(claudeGrants.expiresAt, now)).run()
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
  db.delete(claudeGrants).run()
  db.delete(claudeTokens).run()
}
