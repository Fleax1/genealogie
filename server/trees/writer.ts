import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, max, ne, notExists, notInArray, sql } from 'drizzle-orm'
import type { Contact } from '../../core/account.ts'
import type { ShareBranch } from '../../core/branch.ts'
import { CLAUDE_ACCESS_MS, CLAUDE_LINK_DAYS, CLAUDE_REPLACED_DAYS, CLAUDE_REPLAY_MS, MAX_CLAUDE_LINKS, type ClaudeLinkInput, type ClaudeTreeAccess } from '../../core/claude-link.ts'
import { applyActEdit, type ActEdit } from '../../core/act-entry.ts'
import { applyEdit, EditError, type RecordEdit } from '../../core/edit.ts'
import { caseProblem, type CaseInput } from '../../core/cases.ts'
import type { CopiedFile, CopyInput } from '../../core/copy-people.ts'
import type { CheckException, Limits as CheckLimits } from '../../core/checks.ts'
import type { Pair } from '../../core/duplicates.ts'
import type { ManualPlace } from '../../core/gedcom/app-lines.ts'
import type { GedcomStructure, UnreadableLine } from '../../core/gedcom/model.ts'
import { isExternalFile } from '../../core/gedcom/report.ts'
import { associatesOf, projectTree, readRecord, type PersonEvent, type ProjectedTree } from '../../core/gedcom/project.ts'
import type { Position } from '../../core/gazetteer.ts'
import { readingProblem, type ReadingInput } from '../../core/journal.ts'
import type { MergeEdit } from '../../core/merge-people.ts'
import type { MissingField } from '../../core/missing.ts'
import {
  addPhotoLink, newPhotoRecord, photoFiles, readPortrait, removePhotoLink, setCaption, setPortrait, type Crop, type PhotoEdit,
} from '../../core/photos.ts'
import { correctProposal, imagesOf, inOrder, isLead, MAX_CONTRIBUTED, MAX_PENDING, MAX_PROOFS, needsOf, type Proposal } from '../../core/proposals.ts'
import { applyRelativeEdit, type NewPerson, type RelativeEdit } from '../../core/relatives.ts'
import { canPropose, INVITATION_DAYS, isOwner, type DownloadFormat, type ShareInput } from '../../core/sharing.ts'
import type { LinkState } from '../../core/same-person.ts'
import type { ImportReport, TreeInput } from '../../core/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import {
  accounts,
  associations,
  cases,
  checkExceptions,
  checkLimits,
  changeRecords,
  changes,
  claudeGrants,
  claudeTokens,
  claudeTokenTrees,
  downloads,
  duplicateExceptions,
  events,
  exemptions,
  familyMembers,
  importBases,
  imports,
  individuals,
  mediaFiles,
  names,
  personLinks,
  placePositions,
  proposals,
  proposalSessions,
  readings,
  records,
  sessions,
  settings,
  shares,
  trees,
  treeSnapshots,
  unreadableLines,
  users,
  verifications,
  type CopiedPeople,
  type KeptRecord,
  type MergedRefs,
} from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { planCopy } from './copies.ts'
import { findChange, isUndoable, revisionOf } from './history.ts'
import type { RecordSource } from './merge-source.ts'
import { findRefs, prepareMerge, reverseRefs } from './merges.ts'
import { arePresent, checkGroups, readGroup, readStoredLinks, type PersonRef } from './person-links.ts'
import { findPhoto } from './photos.ts'
import { countPending, findOpenSession, findSession, openProposals } from './proposals.ts'
import { findCase, hasIndividual, hasOwnSpace, OWNER_ID, readAddedOwners, readCurrentImport, readOwnerEmails, readUserByEmail, readVersion, SETTINGS } from './queries.ts'
import { findRecord, findXref, linkPrint, memberRank, openRecordStore, readFamilyLinks } from './record-store.ts'
import { packState, readSnapshot } from './snapshots.ts'

const DAY = 24 * 3600 * 1000

/**
 * Service d'écriture unique : aucune autre partie de l'application ne modifie
 * la base, un test le vérifie. Il enregistre l'auteur, l'origine et le statut.
 */

type Writer = Pick<AppDatabase, 'select' | 'insert' | 'update' | 'delete' | 'get'>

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
function forgetGuestsWithoutTree(tx: Writer): void {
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

const branchColumns = (branch: ShareBranch | null) => ({ branchKind: branch?.kind ?? null, branchPersonId: branch?.personId ?? null })
/** Lève une EditError si ce partage n'est pas possible. */
function checkShare(tx: Writer, scope: TreeScope, { role, branch }: Pick<ShareInput, 'role' | 'branch'>): void {
  if (!branch) return
  if (role !== 'reader') throw new EditError('Une branche se partage en lecture seulement.')
  if (!hasIndividual(tx, scope, branch.personId)) throw new EditError('Cette personne n’est pas dans l’arbre.')
}

/** Ouvre un arbre ou une branche à une adresse, ou change son accès s'il existe. Faux si c'est celle de qui invite. */
export function inviteGuest(db: AppDatabase, scope: TreeScope, email: string, input: ShareInput): boolean {
  return db.transaction(
    (tx) => {
      const { role, seesLiving, canDownload } = input
      checkShare(tx, scope, input)
      const [now, { treeId, userId: hostId }] = [Date.now(), scope]
      const known = readUserByEmail(tx, email)
      if (known?.id === hostId) return false
      const userId = known?.id ?? randomUUID()
      // Le compte existe d'avance : personne ne peut en créer un en se connectant.
      if (!known) tx.insert(users).values({ id: userId, name: 'Invité', email, emailVerified: true, createdAt: new Date(now) }).run()
      const access = { role, seesLiving, canDownload, ...branchColumns(input.branch), expiresAt: now + INVITATION_DAYS * DAY }
      tx.insert(shares).values({ treeId, userId, ...access, createdAt: now }).onConflictDoUpdate({ target: [shares.treeId, shares.userId], set: access }).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Faux si cette personne n'a pas accès à l'arbre. */
export function changeShare(db: AppDatabase, scope: TreeScope, userId: string, { branch, ...change }: Partial<ShareInput>): boolean {
  return db.transaction(
    (tx) => {
      const isIt = and(eq(shares.treeId, scope.treeId), eq(shares.userId, userId))
      const known = tx.select().from(shares).where(isIt).get()
      if (!known) return false
      const role = change.role ?? known.role
      if (branch !== undefined) checkShare(tx, scope, { role, branch })
      // Couper le téléchargement d'une branche dont la personne a disparu reste possible.
      else if (known.branchKind !== null && role !== 'reader') throw new EditError('Une branche se partage en lecture seulement.')
      tx.update(shares).set({ ...change, ...(branch !== undefined && branchColumns(branch)) }).where(isIt).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Note qu'un invité a emporté l'arbre. Le propriétaire n'est pas noté : c'est le sien. */
export function recordDownload(db: AppDatabase, { treeId, userId, seesLiving }: TreeScope, { exportId, format, isBranch }: { exportId: string; format: DownloadFormat; isBranch: boolean }): void {
  db.insert(downloads).values({ treeId, userId, exportId, format, isBranch, seesLiving, createdAt: Date.now() }).onConflictDoNothing().run()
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

/** Claude ne reçoit que les arbres de ce compte, jamais ceux qu'on partage avec lui. */
const ownsAll = (tx: Writer, userId: string, list: readonly ClaudeTreeAccess[]): boolean => {
  const own = new Set(tx.select({ id: trees.id }).from(trees).where(eq(trees.ownerId, userId)).all().map(({ id }) => id))
  return hasOwnSpace(tx, userId) && list.every(({ treeId }) => own.has(treeId))
}
function saveClaudeTrees(tx: Writer, tokenId: string, list: readonly ClaudeTreeAccess[]): void {
  tx.delete(claudeTokenTrees).where(eq(claudeTokenTrees.tokenId, tokenId)).run()
  for (const { treeId, seesLiving } of list) tx.insert(claudeTokenTrees).values({ treeId, tokenId, seesLiving }).run()
}

/** Ce qui empêche ce compte d'ouvrir ces arbres à Claude, s'il y a lieu. */
export function claudeLinkObstacle(db: Writer, userId: string, list: readonly ClaudeTreeAccess[]): 'full' | 'refused' | undefined {
  if (!ownsAll(db, userId, list)) return 'refused'
  return db.select({ id: claudeTokens.id }).from(claudeTokens).where(eq(claudeTokens.userId, userId)).all().length >= MAX_CLAUDE_LINKS ? 'full' : undefined
}
function insertClaudeLink(tx: Writer, userId: string, { name, trees: list }: ClaudeLinkInput, tokenHash: string, now: number): { id: string; expiresAt: number } {
  const link = { id: randomUUID(), expiresAt: now + CLAUDE_LINK_DAYS * DAY }
  tx.insert(claudeTokens).values({ ...link, userId, name, tokenHash, createdAt: now }).run()
  saveClaudeTrees(tx, link.id, list)
  return link
}

/** Ouvre des arbres à Claude. Seule l'empreinte de son jeton est gardée. */
export function createClaudeLink(db: AppDatabase, userId: string, input: ClaudeLinkInput, tokenHash: string): 'done' | 'full' | 'refused' {
  return db.transaction(
    (tx) => {
      const obstacle = claudeLinkObstacle(tx, userId, input.trees)
      if (!obstacle) insertClaudeLink(tx, userId, input, tokenHash, Date.now())
      return obstacle ?? 'done'
    },
    { behavior: 'immediate' },
  )
}

/** Empreintes de deux jetons neufs. */
export interface GrantHashes {
  access: string
  refresh: string
}
const saveGrants = (tx: Writer, link: { id: string; expiresAt: number }, { access, refresh }: GrantHashes, now: number): void =>
  void tx.insert(claudeGrants).values([
    { hash: access, tokenId: link.id, kind: 'access', expiresAt: Math.min(now + CLAUDE_ACCESS_MS, link.expiresAt) },
    { hash: refresh, tokenId: link.id, kind: 'refresh', expiresAt: link.expiresAt },
  ]).run()

/** Ouvre des arbres à claude.ai, une fois la page d'autorisation acceptée. `unused` : empreinte d'un jeton personnel que personne ne connaît. */
export function openClaudeGrant(db: AppDatabase, userId: string, input: ClaudeLinkInput, hashes: GrantHashes & { unused: string }, now = Date.now()): string | undefined {
  return db.transaction(
    (tx) => {
      if (claudeLinkObstacle(tx, userId, input.trees)) return undefined
      const link = insertClaudeLink(tx, userId, input, hashes.unused, now)
      saveGrants(tx, link, hashes, now)
      return link.id
    },
    { behavior: 'immediate' },
  )
}

/**
 * Échange un jeton de renouvellement contre deux jetons neufs. Il ne sert qu'une fois : s'il revient plus tard, quelqu'un en a
 * une copie, et la connexion entière est coupée. Faux si rien n'est donné.
 */
export function renewClaudeGrant(db: AppDatabase, refreshHash: string, hashes: GrantHashes, now = Date.now()): boolean {
  return db.transaction(
    (tx) => {
      const grant = tx.select().from(claudeGrants).where(and(eq(claudeGrants.hash, refreshHash), eq(claudeGrants.kind, 'refresh'), gt(claudeGrants.expiresAt, now))).get()
      const link = grant && tx.select().from(claudeTokens).where(and(eq(claudeTokens.id, grant.tokenId), gt(claudeTokens.expiresAt, now))).get()
      if (!grant || !link || !hasOwnSpace(tx, link.userId)) return false
      if (grant.replacedAt !== null && now - grant.replacedAt > CLAUDE_REPLAY_MS) {
        tx.delete(claudeTokens).where(eq(claudeTokens.id, link.id)).run()
        return false
      }
      tx.delete(claudeGrants).where(and(eq(claudeGrants.tokenId, link.id), lte(claudeGrants.expiresAt, now))).run()
      if (grant.replacedAt === null) {
        tx.update(claudeGrants).set({ replacedAt: now, expiresAt: Math.min(grant.expiresAt, now + CLAUDE_REPLACED_DAYS * DAY) }).where(eq(claudeGrants.hash, refreshHash)).run()
      }
      saveGrants(tx, link, hashes, now)
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Change les arbres d'une connexion, avec effet immédiat. Faux si elle n'existe plus, ou si l'un des arbres n'est pas à ce compte. */
export function changeClaudeLink(db: AppDatabase, userId: string, id: string, list: readonly ClaudeTreeAccess[]): boolean {
  return db.transaction(
    (tx) => {
      const known = tx.select({ id: claudeTokens.id }).from(claudeTokens).where(and(eq(claudeTokens.id, id), eq(claudeTokens.userId, userId))).get()
      if (!known || !ownsAll(tx, userId, list)) return false
      saveClaudeTrees(tx, id, list)
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Coupe une connexion : son jeton ne vaut plus rien, dès maintenant. */
export const revokeClaudeLink = (db: AppDatabase, userId: string, id: string): boolean =>
  db.delete(claudeTokens).where(and(eq(claudeTokens.id, id), eq(claudeTokens.userId, userId))).run().changes > 0

export const touchClaudeLink = (db: AppDatabase, id: string, now: number): void =>
  void db.update(claudeTokens).set({ lastUsedAt: now }).where(eq(claudeTokens.id, id)).run()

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

/** Retire d'une sauvegarde les états d'avant import : leurs images n'y sont pas, et elle doublerait de taille. */
export const forgetSnapshots = (db: AppDatabase): void => void db.delete(treeSnapshots).run()

/** Retire d'une copie de la base ce qui permettrait de se connecter. */
export function forgetSessions(db: AppDatabase): void {
  db.$client.pragma('secure_delete = ON')
  db.delete(sessions).run()
  db.delete(verifications).run()
  db.delete(claudeGrants).run()
  db.delete(claudeTokens).run()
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

/** Ignore une information pour ces personnes, ou la signale de nouveau. Faux, sans rien changer, si l'une d'elles n'est pas dans cet arbre. */
export function markField(db: AppDatabase, scope: TreeScope, individualIds: readonly number[], field: MissingField, isMarked: boolean): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      if (!individualIds.every((id) => hasIndividual(tx, scope, id))) return false
      const createdAt = Date.now()
      for (const individualId of individualIds) {
        if (isMarked) {
          tx.insert(exemptions)
            .values({ treeId, individualId, field, authorId: userId, origin: 'manual', status: 'official', createdAt })
            .onConflictDoNothing()
            .run()
        } else {
          tx.delete(exemptions)
            .where(and(eq(exemptions.treeId, treeId), eq(exemptions.individualId, individualId), eq(exemptions.field, field)))
            .run()
        }
      }
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Place un lieu sur la carte. Sans position, il revient à celle que l'appli déduit de son nom. Faux si l'arbre ne cite pas ce lieu. */
export function placeOnMap(db: AppDatabase, { treeId, userId }: TreeScope, place: string, position: Position | null, isApproximate: boolean | null = null): boolean {
  return db.transaction(
    (tx) => {
      if (!tx.select({ id: events.recordId }).from(events).where(and(eq(events.treeId, treeId), eq(events.place, place))).limit(1).get()) return false
      tx.delete(placePositions).where(and(eq(placePositions.treeId, treeId), eq(placePositions.place, place))).run()
      if (position) {
        const [latitude, longitude] = position
        tx.insert(placePositions).values({ treeId, place, latitude, longitude, isApproximate, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Ajoute une lecture au journal, ou corrige celle qui porte ce numéro. Faux si elle n'est plus dans cet arbre. */
export function saveReading(db: AppDatabase, scope: TreeScope, reading: ReadingInput, id?: number): boolean {
  const problem = readingProblem(reading)
  if (problem) throw new EditError(problem)
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      const isIt = and(eq(readings.treeId, treeId), eq(readings.id, id ?? 0))
      const before = id === undefined ? undefined : tx.select({ personIds: readings.personIds }).from(readings).where(isIt).get()
      if (id !== undefined && !before) return false
      // Une personne supprimée depuis reste citée : elle peut revenir.
      if (!reading.personIds.every((one) => before?.personIds.includes(one) || hasIndividual(tx, scope, one))) throw new EditError('Une des personnes cherchées n’est plus dans l’arbre.')
      if (before) tx.update(readings).set({ ...reading }).where(isIt).run()
      else tx.insert(readings).values({ ...reading, treeId, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).run()
      return true
    },
    { behavior: 'immediate' },
  )
}
export const deleteReading = (db: AppDatabase, { treeId }: TreeScope, id: number): boolean =>
  db.delete(readings).where(and(eq(readings.treeId, treeId), eq(readings.id, id))).run().changes > 0

/** Juge normal un contrôle de cohérence, ou le signale de nouveau. Faux si une de ses personnes n'est plus dans cet arbre. */
export function markCheck(db: AppDatabase, scope: TreeScope, { rule, personIds, print }: CheckException, isNormal: boolean): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      if (!personIds.every((id) => hasIndividual(tx, scope, id))) return false
      if (isNormal) {
        tx.insert(checkExceptions).values({ treeId, rule, personIds: [...personIds], print, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).onConflictDoNothing().run()
      } else {
        tx.delete(checkExceptions)
          .where(and(eq(checkExceptions.treeId, treeId), eq(checkExceptions.rule, rule), eq(checkExceptions.personIds, [...personIds]), eq(checkExceptions.print, print))).run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}
/** Retient que deux fiches sont deux personnes, ou l'oublie. Faux si l'une d'elles n'est plus dans cet arbre. */
export function markDistinct(db: AppDatabase, scope: TreeScope, [firstId, secondId]: Pair, isDistinct: boolean): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      if (![firstId, secondId].every((id) => hasIndividual(tx, scope, id))) return false
      if (isDistinct) {
        tx.insert(duplicateExceptions).values({ treeId, firstId, secondId, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() }).onConflictDoNothing().run()
      } else {
        tx.delete(duplicateExceptions).where(and(eq(duplicateExceptions.treeId, treeId), eq(duplicateExceptions.firstId, firstId), eq(duplicateExceptions.secondId, secondId))).run()
      }
      return true
    },
    { behavior: 'immediate' },
  )
}
/** Efface les liens entre deux fiches, dans les deux arbres, y compris ceux écrits avant une fusion. */
function clearLinks(tx: Writer, one: PersonRef, others: readonly PersonRef[]): void {
  const isIn = new Set(others.map(({ treeId, id }) => `${treeId}.${id}`))
  for (const { personId, other, row } of readStoredLinks(tx, one)) {
    if (personId !== one.id || !isIn.has(`${other.treeId}.${other.id}`)) continue
    for (const [treeId, mine, otherTreeId, theirs] of [[one.treeId, row.personId, row.otherTreeId, row.otherId], [row.otherTreeId, row.otherId, one.treeId, row.personId]] as const) {
      tx.delete(personLinks).where(and(eq(personLinks.treeId, treeId), eq(personLinks.personId, mine), eq(personLinks.otherTreeId, otherTreeId), eq(personLinks.otherId, theirs))).run()
    }
  }
}
function insertLink(tx: Writer, userId: string, one: PersonRef, other: PersonRef, state: LinkState): void {
  const base = { state, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() } as const
  for (const [a, b] of [[one, other], [other, one]] as const) tx.insert(personLinks).values({ treeId: a.treeId, personId: a.id, otherTreeId: b.treeId, otherId: b.id, ...base }).run()
}
/**
 * Dit que deux fiches de deux arbres sont la même personne, deux personnes, ou l'oublie. Relier deux fiches relie aussi celles
 * qui le sont déjà à l'une ou à l'autre ; délier détache la seconde de toutes. Faux si l'une d'elles n'est plus dans son arbre.
 */
export function linkPeople(db: AppDatabase, scope: TreeScope, personId: number, otherScope: TreeScope, otherId: number, state: LinkState | null): boolean {
  return db.transaction(
    (tx) => {
      if (!arePresent(tx, [[scope, personId], [otherScope, otherId]])) return false
      const [one, other] = [{ treeId: scope.treeId, id: personId }, { treeId: otherScope.treeId, id: otherId }]
      const group = readGroup(tx, one)
      const isLinked = group.some(({ treeId, id }) => treeId === other.treeId && id === otherId)
      if (state === 'same') {
        if (isLinked) return true
        const others = readGroup(tx, other)
        checkGroups(tx, group, others)
        for (const a of group) {
          clearLinks(tx, a, others)
          for (const b of others) insertLink(tx, scope.userId, a, b, 'same')
        }
        return true
      }
      clearLinks(tx, other, isLinked ? group : [one])
      if (state === 'different') insertLink(tx, scope.userId, one, other, 'different')
      return true
    },
    { behavior: 'immediate' },
  )
}
export function saveCheckLimits(db: AppDatabase, { treeId, userId }: TreeScope, limits: CheckLimits): void {
  const row = { limits, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now() } as const
  db.insert(checkLimits).values({ treeId, ...row }).onConflictDoUpdate({ target: checkLimits.treeId, set: row }).run()
}

/** Ouvre un dossier d'énigme. Renvoie son numéro. */
export function openCase(db: AppDatabase, scope: TreeScope, input: CaseInput): number {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      checkCase(tx, scope, input)
      const now = Date.now()
      return tx.insert(cases).values({ ...input, treeId, authorId: userId, origin: 'manual', status: 'official', createdAt: now, updatedAt: now }).returning({ id: cases.id }).get().id
    },
    { behavior: 'immediate' },
  )
}
function checkCase(tx: Writer, scope: TreeScope, input: CaseInput, before?: CaseInput): void {
  const problem = caseProblem(input)
  if (problem) throw new EditError(problem)
  // Une personne ou un acte supprimé depuis reste cité : il peut revenir.
  const known = new Set([...(before?.personIds ?? []), ...(before?.hypotheses ?? []).map(({ personId }) => personId)])
  if (![...input.personIds, ...input.hypotheses.map(({ personId }) => personId)].every((id) => id === null || known.has(id) || hasIndividual(tx, scope, id))) throw new EditError('Une des personnes citées n’est plus dans l’arbre.')
  const acts = new Set((before?.clues ?? []).map(({ actId }) => actId))
  if (!input.clues.every(({ actId }) => actId === null || acts.has(actId) || findRecord(tx, scope, actId)?.kind === 'SOUR')) throw new EditError('Un des actes cités n’est plus dans l’arbre.')
  // Un numéro négatif dit qu'une proposition de Claude a été validée : il ne s'invente pas.
  const isKept = (list: readonly { id: number }[], old: readonly { id: number }[] = []) => list.every(({ id }) => id > 0 || old.some((one) => one.id === id))
  if (!isKept(input.hypotheses, before?.hypotheses) || !isKept(input.clues, before?.clues)) throw new EditError('Ce dossier n’est pas valide.')
}
const writeCase = (tx: Writer, { treeId }: TreeScope, id: number, input: CaseInput) =>
  tx.update(cases).set({ ...pickCase(input), revision: sql`${cases.revision} + 1`, updatedAt: Date.now() }).where(and(eq(cases.treeId, treeId), eq(cases.id, id))).run()
const pickCase = ({ question, state, note, personIds, hypotheses, clues }: CaseInput): CaseInput => ({ question, state, note, personIds, hypotheses, clues })

/** Remplace un dossier, s'il n'a pas changé depuis `revision`. */
export function saveCase(db: AppDatabase, scope: TreeScope, id: number, revision: number, input: CaseInput): 'done' | 'missing' | 'stale' {
  return db.transaction(
    (tx) => {
      const before = findCase(tx, scope, id)
      if (!before) return 'missing'
      if (before.revision !== revision) return 'stale'
      checkCase(tx, scope, input, before)
      writeCase(tx, scope, id, input)
      return 'done'
    },
    { behavior: 'immediate' },
  )
}
/** Supprime un dossier. Les pistes que Claude y proposait encore sont refusées avec lui. */
export function deleteCase(db: AppDatabase, { treeId, userId }: TreeScope, id: number): boolean {
  return db.transaction(
    (tx) => {
      if (tx.delete(cases).where(and(eq(cases.treeId, treeId), eq(cases.id, id))).run().changes === 0) return false
      tx.update(proposals).set({ state: 'refused', refusal: 'Ce dossier a été supprimé.', decidedAt: Date.now(), decidedBy: userId })
        .where(and(eq(proposals.treeId, treeId), eq(proposals.state, 'pending'), sql`json_extract(${proposals.content}, '$.content.caseId') = ${id}`)).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Ligne de la table `events` pour un événement lu dans une fiche. */
const eventRow = (event: PersonEvent) => ({
  tag: event.tag, type: event.type ?? null, value: event.value ?? null, valueKey: event.valueKey ?? null,
  dateRaw: event.dateRaw ?? null, datePhrase: event.datePhrase ?? null, dateKind: event.dateKind ?? null,
  dateMin: event.dateMin ?? null, dateMax: event.dateMax ?? null, placeRaw: event.placeRaw ?? null, place: event.place ?? null, latitude: event.latitude ?? null, longitude: event.longitude ?? null,
  hasProof: event.hasProof ?? false,
})

/** Remplace une fiche et refait sa lecture. Les liens de famille se refont à part. Les images importées ne passent jamais ici. */
function saveRecord(tx: Writer, scope: TreeScope, recordId: number, structure: GedcomStructure): void {
  const { treeId } = scope
  const isRecord = and(eq(records.treeId, treeId), eq(records.id, recordId))
  tx.update(records).set({ structure, xref: structure.xref ?? null }).where(isRecord).run()
  tx.delete(names).where(and(eq(names.treeId, treeId), eq(names.individualId, recordId))).run()
  tx.delete(events).where(and(eq(events.treeId, treeId), eq(events.recordId, recordId))).run()
  tx.delete(associations).where(and(eq(associations.treeId, treeId), eq(associations.recordId, recordId))).run()

  if (structure.tag === 'OBJE') {
    tx.delete(mediaFiles).where(and(eq(mediaFiles.treeId, treeId), eq(mediaFiles.recordId, recordId))).run()
    // Une image copiée d'un autre arbre a pu perdre son fichier : sa fiche dit qu'il manque.
    const photos = new Map(photoFiles(structure).map(({ path, name }) => [path, name]))
    for (const [position, path] of structure.children.flatMap(({ tag, payload }) => (tag === 'FILE' && payload ? [payload] : [])).entries()) {
      const storedName = photos.get(path) ?? null
      tx.insert(mediaFiles).values({ treeId, recordId, position, path, state: storedName !== null ? 'stored' : isExternalFile(path) ? 'external' : 'missing', storedName }).run()
    }
  }
  const reading = readRecord(structure)
  if (structure.tag === 'INDI') {
    const portrait = readPortrait(structure)
    const source = portrait?.source === undefined ? undefined : findXref(tx, scope, portrait.source)
    const portraitOf = source?.kind === 'OBJE' ? source.id : null
    tx.update(individuals).set({ sex: reading.sex ?? null, portrait: portrait?.name ?? null, portraitOf }).where(and(eq(individuals.treeId, treeId), eq(individuals.id, recordId))).run()
  }
  for (const [position, { type = null, raw, given, surname, key }] of reading.names.entries()) {
    tx.insert(names).values({ treeId, individualId: recordId, position, type, raw, given, surname, key }).run()
  }
  for (const [position, event] of reading.events.entries()) tx.insert(events).values({ treeId, recordId, position, ...eventRow(event) }).run()
  for (const xref of associatesOf(structure)) {
    const target = findXref(tx, scope, xref)
    if (target?.kind === 'INDI') tx.insert(associations).values({ treeId, recordId, individualId: target.id }).run()
  }
}

interface RecordChange {
  recordId: number
  /** null pour une fiche créée. */
  before: GedcomStructure | null
  /** null pour une fiche supprimée. */
  after: GedcomStructure | null
  /** Pour remettre à sa place une fiche supprimée plus tôt. */
  kept?: KeptRecord | null
}

/** Ajoute une fiche, à la fin de l'arbre ou à la place qu'elle avait. */
function insertRecord(tx: Writer, { treeId, userId }: TreeScope, recordId: number, structure: GedcomStructure, kept: KeptRecord | null | undefined, origin: 'manual' | 'claude'): void {
  const last = tx.select({ position: max(records.position) }).from(records).where(eq(records.treeId, treeId)).get()?.position ?? -1
  const base = kept ?? { position: last + 1, authorId: userId, origin, status: 'official', createdAt: Date.now(), marks: [] }
  const authorOf = authorReader(tx, userId)
  const { marks, authorId, ...row } = base
  tx.insert(records).values({ ...row, id: recordId, treeId, kind: structure.tag, xref: structure.xref ?? null, structure, authorId: authorOf(authorId) }).run()
  if (structure.tag !== 'INDI') return
  tx.insert(individuals).values({ treeId, id: recordId }).run()
  for (const mark of marks) tx.insert(exemptions).values({ ...mark, treeId, individualId: recordId, authorId: authorOf(mark.authorId) }).run()
}

/** Supprime une fiche, avec tout ce qui en est lu. Renvoie de quoi la remettre à sa place. */
function removeRecord(tx: Writer, scope: TreeScope, recordId: number): KeptRecord {
  const { treeId } = scope
  const { position, authorId, origin, status, createdAt } = findRecord(tx, scope, recordId)!
  const marks = tx.select({ field: exemptions.field, authorId: exemptions.authorId, origin: exemptions.origin, status: exemptions.status, createdAt: exemptions.createdAt })
    .from(exemptions).where(and(eq(exemptions.treeId, treeId), eq(exemptions.individualId, recordId))).all()
  tx.delete(records).where(and(eq(records.treeId, treeId), eq(records.id, recordId))).run()
  return { position, authorId, origin, status, createdAt, marks }
}

/** Retire les liens d'une famille et referme leur place. Renvoie les personnes qu'elle reliait. */
function clearMembers(tx: Writer, { treeId }: TreeScope, familyId: number): number[] {
  const isMember = and(eq(familyMembers.treeId, treeId), eq(familyMembers.familyId, familyId))
  const rows = tx.select({ id: familyMembers.individualId, position: familyMembers.position }).from(familyMembers).where(isMember).orderBy(asc(familyMembers.position)).all()
  tx.delete(familyMembers).where(isMember).run()
  // Des rangs qui se suivent se referment d'un coup.
  const runs: { last: number; size: number }[] = []
  for (const { position } of rows) {
    const run = runs.at(-1)
    if (run?.last === position - 1) Object.assign(run, { last: position, size: run.size + 1 })
    else runs.push({ last: position, size: 1 })
  }
  for (const { last, size } of runs.reverse()) {
    tx.update(familyMembers).set({ position: sql`${familyMembers.position} - ${size}` }).where(and(eq(familyMembers.treeId, treeId), gt(familyMembers.position, last))).run()
  }
  return [...new Set(rows.map(({ id }) => id))]
}

/** Relit les liens d'une famille et les range comme le ferait un import. */
function saveMembers(tx: Writer, scope: TreeScope, familyId: number, before: readonly number[]): void {
  const { treeId } = scope
  const links = readFamilyLinks(tx, scope, familyId, before)
  if (links.length === 0) return
  const start = memberRank(tx, scope, familyId)
  tx.update(familyMembers).set({ position: sql`${familyMembers.position} + ${links.length}` }).where(and(eq(familyMembers.treeId, treeId), gte(familyMembers.position, start))).run()
  for (const [rank, { individualId, role, side = null, pedigree = null }] of links.entries()) {
    tx.insert(familyMembers).values({ treeId, familyId, individualId, role, position: start + rank, side, pedigree }).run()
  }
}

/** Familles dont les liens changent avec ces fiches. */
function touchedFamilies(tx: Writer, scope: TreeScope, list: readonly RecordChange[]): Set<number> {
  const found = new Set<number>()
  for (const { recordId, before, after } of list) {
    if (linkPrint(before) === linkPrint(after)) continue
    if ((after ?? before)!.tag === 'FAM') found.add(recordId)
    for (const { tag, pointer } of [...(before?.children ?? []), ...(after?.children ?? [])]) {
      const family = (tag === 'FAMC' || tag === 'FAMS') && pointer !== undefined ? findXref(tx, scope, pointer) : undefined
      if (family?.kind === 'FAM') found.add(family.id)
    }
  }
  return found
}

/** La première personne d'un arbre vide en devient la racine. La racine ne se supprime pas tant qu'il reste quelqu'un d'autre. */
function checkRoot(tx: Writer, { treeId }: TreeScope): void {
  const rootId = tx.select({ rootId: trees.rootId }).from(trees).where(eq(trees.id, treeId)).get()!.rootId
  const people = tx.select({ id: individuals.id }).from(individuals).where(eq(individuals.treeId, treeId)).limit(2).all()
  if (rootId === null) {
    if (people.length === 1) tx.update(trees).set({ rootId: people[0]!.id }).where(eq(trees.id, treeId)).run()
    return
  }
  if (tx.select({ id: individuals.id }).from(individuals).where(and(eq(individuals.treeId, treeId), eq(individuals.id, rootId))).get()) return
  if (people.length > 0) throw new EditError('Cette personne est l’individu racine de l’arbre. Choisis d’abord une autre racine.')
  tx.update(trees).set({ rootId: null }).where(eq(trees.id, treeId)).run()
}

/** Applique un changement et le garde dans l'historique. Renvoie son numéro. */
function saveChange(tx: Writer, scope: TreeScope, importId: number, list: readonly RecordChange[], { undoes = null, origin = 'manual', proposedBy = null, merged = null, copied = null }: { undoes?: number | null; origin?: 'manual' | 'claude'; proposedBy?: string | null; merged?: MergedRefs | null; copied?: CopiedPeople | null } = {}): number {
  const { treeId, userId } = scope
  const now = Date.now()
  const { id } = tx.insert(changes)
    .values({ treeId, importId, undoes, merged, copied, authorId: userId, proposedBy, origin, status: 'official', createdAt: now })
    .returning({ id: changes.id }).get()

  const members = new Map([...touchedFamilies(tx, scope, list)].map((familyId) => [familyId, clearMembers(tx, scope, familyId)]))
  const removed = new Map<number, KeptRecord>()
  for (const { recordId, after } of list) if (after === null) removed.set(recordId, removeRecord(tx, scope, recordId))
  for (const { recordId, before, after, kept } of list) if (before === null && after !== null) insertRecord(tx, scope, recordId, after, kept, origin)
  // Une fois toutes les fiches en place : l'une peut citer l'autre.
  for (const { recordId, after } of list) if (after !== null) saveRecord(tx, scope, recordId, after)
  const families = members.size === 0 ? [] : tx.select({ id: records.id }).from(records)
    .where(and(eq(records.treeId, treeId), inArray(records.id, [...members.keys()]))).orderBy(asc(records.position)).all()
  for (const family of families) saveMembers(tx, scope, family.id, members.get(family.id)!)
  if (list.some(({ before, after }) => before === null || after === null)) checkRoot(tx, scope)

  for (const { recordId, before, after } of list) {
    tx.insert(changeRecords).values({ treeId, changeId: id, recordId, before, after, kept: removed.get(recordId) ?? null }).run()
  }
  tx.update(trees).set({ updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
  return id
}

export type EditOutcome = { state: 'missing' | 'stale' | 'unchanged' } | { state: 'done'; /** null si l'arbre n'a pas changé : une piste entre dans un dossier. */ changeId: number | null; personId?: number | null; actId?: number }

/**
 * Modifie une personne ou une union. « stale » : la fiche a changé depuis sa lecture, rien n'est écrit.
 * Lève une EditError si la saisie n'est pas valide.
 */
export function editRecord(db: AppDatabase, scope: TreeScope, recordId: number, revision: string, edit: RecordEdit): EditOutcome {
  return db.transaction(
    (tx) => {
      const record = findRecord(tx, scope, recordId)
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined || !record || (record.kind !== 'INDI' && record.kind !== 'FAM')) return { state: 'missing' }
      if (revisionOf(record.structure) !== revision) return { state: 'stale' }
      const after = applyEdit(record.structure, edit)
      if (after === record.structure) return { state: 'unchanged' }
      const isKnown = (xref: string) => findXref(tx, scope, xref)?.kind === 'SOUR'
      if (edit.kind === 'citations' && !edit.citations.every(({ at, source }) => at !== null || isKnown(source))) throw new EditError('Cet acte n’est plus dans l’arbre.')
      return { state: 'done', changeId: saveChange(tx, scope, importId, [{ recordId, before: record.structure, after }]) }
    },
    { behavior: 'immediate' },
  )
}

/**
 * Ajoute, relie, détache ou supprime une personne. `version` est celle de l'arbre que l'utilisateur a sous les yeux :
 * « stale » s'il a changé depuis. Lève une EditError si le changement n'est pas possible.
 */
export function editRelatives(db: AppDatabase, scope: TreeScope, version: string, edit: RelativeEdit): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (readVersion(tx, scope) !== version) return { state: 'stale' }
      const { records: list, personId } = applyRelativeEdit(openRecordStore(tx, scope), edit)
      return list.length === 0 ? { state: 'unchanged' } : { state: 'done', changeId: saveChange(tx, scope, importId, list), personId }
    },
    { behavior: 'immediate' },
  )
}

/**
 * Ajoute, complète ou supprime un acte, avec ce qu'il dit des personnes. `images` : fichiers déjà dans le dossier des photos.
 * « stale » si l'arbre a changé depuis `version`. Un simple dépôt d'images ne touche personne : il passe toujours.
 */
export function editActs(db: AppDatabase, scope: TreeScope, version: string, edit: ActEdit, images: readonly string[]): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (edit.kind !== 'deposit' && readVersion(tx, scope) !== version) return { state: 'stale' }
      const { records: list, actId } = applyActEdit(openRecordStore(tx, scope), edit, images)
      return list.length === 0 ? { state: 'unchanged' } : { state: 'done', changeId: saveChange(tx, scope, importId, list), actId }
    },
    { behavior: 'immediate' },
  )
}

/** Ajoute la première personne d'un arbre vide. « stale » s'il ne l'est plus. */
export function addFirstPerson(db: AppDatabase, scope: TreeScope, person: NewPerson): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (!isEmpty(tx, scope)) return { state: 'stale' }
      const { records: list, personId } = applyRelativeEdit(openRecordStore(tx, scope), { kind: 'person', who: { person } })
      return { state: 'done', changeId: saveChange(tx, scope, importId, list), personId }
    },
    { behavior: 'immediate' },
  )
}

/** Ajoute une photo à une personne. Le fichier est déjà dans le dossier des photos, sous ce nom. */
export function addPhoto(db: AppDatabase, scope: TreeScope, personId: number, name: string, caption: string): EditOutcome {
  return db.transaction(
    (tx) => {
      const person = findRecord(tx, scope, personId)
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined || person?.kind !== 'INDI') return { state: 'missing' }
      const { id, xref } = openRecordStore(tx, scope).reserve('OBJE')
      const changeId = saveChange(tx, scope, importId, [
        { recordId: id, before: null, after: newPhotoRecord(xref, name) },
        { recordId: personId, before: person.structure, after: addPhotoLink(person.structure, xref, caption) },
      ])
      return { state: 'done', changeId }
    },
    { behavior: 'immediate' },
  )
}

/** Portrait à enregistrer : son fichier, déjà dans le dossier des photos, et l'image de la fiche dont il est tiré. */
export interface NewPortrait {
  kind: 'portrait'
  recordId: number
  name: string
  crop: Crop
}

/** Change la légende, le portrait ou les photos d'une personne. « stale » : la fiche a changé depuis sa lecture, rien n'est écrit. */
export function editPhotos(db: AppDatabase, scope: TreeScope, personId: number, revision: string, edit: PhotoEdit | NewPortrait): EditOutcome {
  return db.transaction(
    (tx) => {
      const person = findRecord(tx, scope, personId)
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined || person?.kind !== 'INDI') return { state: 'missing' }
      const { structure: before } = person
      if (revisionOf(before) !== revision) return { state: 'stale' }
      const save = (after: GedcomStructure, others: readonly RecordChange[] = []): EditOutcome =>
        (after === before ? { state: 'unchanged' } : { state: 'done', changeId: saveChange(tx, scope, importId, [...others, { recordId: personId, before, after }]) })
      if (edit.kind === 'no-portrait') return save(setPortrait(before, null))

      const image = findRecord(tx, scope, edit.recordId)
      if (image?.kind !== 'OBJE' || image.xref === null) throw new EditError('Cette photo n’est plus dans l’arbre.')
      const { xref } = image
      if (edit.kind === 'portrait') return save(setPortrait(before, { name: edit.name, source: xref, crop: edit.crop }))
      if (findPhoto(tx, scope, xref) !== image.id) throw new EditError('Cette image vient du fichier importé : elle ne se modifie pas ici.')
      if (edit.kind === 'caption') return save(setCaption(before, xref, edit.caption))
      const isShared = openRecordStore(tx, scope).citing(xref).some((id) => id !== personId)
      return save(removePhotoLink(before, xref), isShared ? [] : [{ recordId: image.id, before: image.structure, after: null }])
    },
    { behavior: 'immediate' },
  )
}

/** Remplace une personne par une autre partout où elle est citée hors des fiches. Ce qui a changé depuis reste comme il est. */
function applyRefs(tx: Writer, { treeId, userId }: TreeScope, refs: MergedRefs): void {
  const authorOf = authorReader(tx, userId)
  for (const { id, before, after } of refs.readings) {
    tx.update(readings).set({ personIds: after }).where(and(eq(readings.treeId, treeId), eq(readings.id, id), eq(readings.personIds, before))).run()
  }
  for (const { id, people, hypotheses } of refs.cases) {
    const isIt = and(eq(cases.treeId, treeId), eq(cases.id, id))
    const known = tx.select({ personIds: cases.personIds, hypotheses: cases.hypotheses }).from(cases).where(isIt).get()
    if (!known) continue
    const next = known.hypotheses.map((one) => {
      const move = hypotheses.find((other) => other.id === one.id && other.before === one.personId)
      return move ? { ...one, personId: move.after } : one
    })
    const personIds = people && isDeepStrictEqual(known.personIds, people.before) ? people.after : known.personIds
    // La nouvelle révision empêche un écran resté ouvert de remettre l'ancienne personne.
    tx.update(cases).set({ personIds, hypotheses: next, revision: sql`${cases.revision} + 1` }).where(isIt).run()
  }
  for (const { id, before, after } of refs.proposals) {
    const isIt = and(eq(proposals.treeId, treeId), eq(proposals.id, id))
    if (isDeepStrictEqual(tx.select({ content: proposals.content }).from(proposals).where(isIt).get()?.content, before)) tx.update(proposals).set({ content: after }).where(isIt).run()
  }
  for (const { id, before, after } of refs.made) tx.update(proposals).set({ madeId: after }).where(and(eq(proposals.treeId, treeId), eq(proposals.id, id), eq(proposals.madeId, before))).run()

  for (const { rule, personIds, print } of refs.checks.removed) {
    tx.delete(checkExceptions).where(and(eq(checkExceptions.treeId, treeId), eq(checkExceptions.rule, rule), eq(checkExceptions.personIds, personIds), eq(checkExceptions.print, print))).run()
  }
  for (const row of refs.checks.added) tx.insert(checkExceptions).values({ ...row, treeId, authorId: authorOf(row.authorId) }).onConflictDoNothing().run()
  for (const { firstId, secondId } of refs.distinct.removed) {
    tx.delete(duplicateExceptions).where(and(eq(duplicateExceptions.treeId, treeId), eq(duplicateExceptions.firstId, firstId), eq(duplicateExceptions.secondId, secondId))).run()
  }
  for (const row of refs.distinct.added) tx.insert(duplicateExceptions).values({ ...row, treeId, authorId: authorOf(row.authorId) }).onConflictDoNothing().run()
  for (const { userId: guestId, before, after } of refs.shares ?? []) {
    tx.update(shares).set({ branchPersonId: after }).where(and(eq(shares.treeId, treeId), eq(shares.userId, guestId), eq(shares.branchPersonId, before))).run()
  }
  for (const { individualId, field } of refs.marks.removed) {
    tx.delete(exemptions).where(and(eq(exemptions.treeId, treeId), eq(exemptions.individualId, individualId), eq(exemptions.field, field))).run()
  }
  for (const row of refs.marks.added) tx.insert(exemptions).values({ ...row, treeId, authorId: authorOf(row.authorId) }).onConflictDoNothing().run()
}

/**
 * Réunit deux fiches de la même personne. Tout ce qui citait la seconde cite la première. « stale » si l'arbre a changé depuis
 * `version`. Lève une EditError si un choix manque, ou si ces deux personnes ne peuvent pas être la même.
 */
export function mergeRecords(db: AppDatabase, scope: TreeScope, version: string, edit: MergeEdit): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      if (importId === undefined) return { state: 'missing' }
      if (readVersion(tx, scope) !== version) return { state: 'stale' }
      const { records: list, pending } = prepareMerge(tx, scope, edit)
      if (pending.length > 0) throw new EditError('Choisis d’abord ce que tu gardes, là où les deux fiches ne disent pas la même chose.')
      const { keptId, otherId } = edit
      const merged = findRefs(tx, scope, otherId, keptId)
      const changeId = saveChange(tx, scope, importId, list, { merged })
      applyRefs(tx, scope, merged)
      return { state: 'done', changeId, personId: keptId }
    },
    { behavior: 'immediate' },
  )
}

/**
 * Copie des personnes d'un arbre vers un autre, avec ce qu'elles citent, et les relie à leurs fiches de départ. L'arbre de
 * départ `from` n'est que lu. `nameFile` : fichiers déjà copiés parmi les photos de l'autre. « stale » si l'un des deux a changé.
 */
export function copyPeople(db: AppDatabase, from: TreeScope, to: TreeScope, input: CopyInput, nameFile: (file: CopiedFile) => string | undefined): EditOutcome {
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, to)?.id
      if (importId === undefined) return { state: 'missing' }
      if (readVersion(tx, from) !== input.version || readVersion(tx, to) !== input.otherVersion) return { state: 'stale' }
      const { records: list, created, counts, startId, joined, added } = planCopy(tx, from, to, input, nameFile)
      const tags = new Map(list.map(({ recordId, after }) => [recordId, after?.tag]))
      const { name } = tx.select({ name: trees.name }).from(trees).where(eq(trees.id, from.treeId)).get()!
      const docs = created.filter(([, id]) => !['INDI', 'FAM'].includes(tags.get(id)!)).map(([source, id]): [number, number] => [source, id])
      const copied: CopiedPeople = { from: { treeId: from.treeId, name }, counts, startId, docs, links: joined }
      const wasEmpty = isEmpty(tx, to)
      const changeId = saveChange(tx, to, importId, list, { copied })
      for (const [one, other] of joined) clearLinks(tx, one, [other])
      for (const [one, other] of [...joined, ...added]) insertLink(tx, to.userId, one, other, 'same')
      if (wasEmpty) setFirstRoot(tx, to, startId)
      return { state: 'done', changeId, personId: startId }
    },
    { behavior: 'immediate' },
  )
}
const isEmpty = (tx: Writer, { treeId }: TreeScope) => tx.select({ id: individuals.id }).from(individuals).where(eq(individuals.treeId, treeId)).limit(1).get() === undefined
/** Un arbre qui était vide part de la personne choisie. */
function setFirstRoot(tx: Writer, { treeId }: TreeScope, personId: number | null): void {
  tx.update(trees).set({ rootId: personId }).where(and(eq(trees.id, treeId), isNull(trees.rootId))).run()
}
/** Ce qu'une copie avait apporté et qui sert ailleurs depuis reste en place : une source reprise par une autre copie, par exemple. */
function checkCopyUndo(tx: Writer, scope: TreeScope, list: readonly RecordChange[]): readonly RecordChange[] {
  const next = new Map(list.map(({ recordId, after }) => [recordId, after]))
  const removed = new Map(list.flatMap(({ before, after }) => (after === null && before?.xref !== undefined ? [[before.xref, before] as const] : [])))
  // Tout l'arbre est lu une fois : chercher qui cite chaque fiche serait bien plus long.
  const waiting = tx.select({ id: records.id, structure: records.structure }).from(records).where(eq(records.treeId, scope.treeId)).all()
    .flatMap(({ id, structure }) => pointersOf(next.has(id) ? next.get(id)! : structure))
  for (let xref = waiting.pop(); xref !== undefined; xref = waiting.pop()) {
    const record = removed.get(xref)
    if (!record) continue
    if (record.tag === 'INDI' || record.tag === 'FAM') throw new EditError('Une des personnes copiées est citée par une autre fiche depuis. Retire d’abord ce lien.')
    removed.delete(xref)
    waiting.push(...pointersOf(record))
  }
  return list.filter(({ before, after }) => after !== null || before?.xref === undefined || removed.has(before.xref))
}
const turnCopy = ({ isRemoved, ...copied }: CopiedPeople): CopiedPeople => (isRemoved ? copied : { ...copied, isRemoved: true })
/** Les liens posés par une copie partent avec elle, et reviennent si elle est rétablie. */
function followCopy(tx: Writer, scope: TreeScope, { links, startId, isRemoved }: CopiedPeople, wasEmpty: boolean): void {
  if (isRemoved) {
    for (const [one, other] of links) clearLinks(tx, one, [other])
    return
  }
  const isThere = ({ treeId, id }: PersonRef) => tx.select({ id: individuals.id }).from(individuals).where(and(eq(individuals.treeId, treeId), eq(individuals.id, id))).get() !== undefined
  for (const [one, other] of links) {
    if (!isThere(one) || !isThere(other)) continue
    clearLinks(tx, one, [other])
    insertLink(tx, scope.userId, one, other, 'same')
  }
  const owners = new Map<string, number>()
  for (const { personId, other, state } of readStoredLinks(tx, scope)) {
    if (state !== 'same') continue
    const key = `${other.treeId}.${other.id}`
    if ((owners.get(key) ?? personId) !== personId) throw new EditError('Une de ces personnes a été copiée ou reliée de nouveau depuis : cette copie ne se rétablit plus.')
    owners.set(key, personId)
  }
  if (wasEmpty) setFirstRoot(tx, scope, startId)
}

/** Identifiants que cite une fiche, à tout niveau. */
const pointersOf = (structure: GedcomStructure | null): string[] => (structure?.children ?? []).flatMap((child) => [...(child.pointer === undefined ? [] : [child.pointer]), ...pointersOf(child)])

/**
 * Une annulation ne laisse aucune fiche citer un acte absent : celui qu'un autre changement a cité depuis, ou supprimé.
 * Un dépôt qui sert encore à d'autres actes reste en place.
 */
function checkUndo(tx: Writer, scope: TreeScope, list: readonly RecordChange[]): readonly RecordChange[] {
  const store = openRecordStore(tx, scope)
  const touched = new Set(list.map(({ recordId }) => recordId))
  const kept = list.filter(({ before, after }) => {
    if (after !== null || before?.xref === undefined || (before.tag !== 'SOUR' && before.tag !== 'REPO')) return true
    if (store.citing(before.xref).every((id) => touched.has(id))) return true
    if (before.tag === 'REPO') return false
    throw new EditError('Cet acte est cité par une autre fiche depuis. Annule d’abord ce changement, ou supprime l’acte.')
  })
  const restored = new Set(list.flatMap(({ after }) => after?.xref ?? []))
  for (const { before, after } of list) {
    const known = new Set(pointersOf(before))
    for (const xref of new Set(pointersOf(after))) {
      if (known.has(xref) || restored.has(xref) || findXref(tx, scope, xref)) continue
      // Un lien vers une fiche absente du fichier importé n'empêche rien. Une fiche supprimée ici, si.
      const isRemoved = tx.select({ id: changeRecords.recordId }).from(changeRecords)
        .where(and(eq(changeRecords.treeId, scope.treeId), isNull(changeRecords.after), sql`json_extract(${changeRecords.before}, '$.xref') = ${xref}`)).limit(1).get()
      if (isRemoved) throw new EditError('Cette version cite une fiche ou un acte supprimé depuis. Annule d’abord sa suppression.')
    }
  }
  return kept
}

/** Annuler la validation d'une proposition la remet en attente. Annuler cette annulation la valide de nouveau. */
function followUndo(tx: Writer, scope: TreeScope, change: NonNullable<ReturnType<typeof findChange>>): void {
  let [origin, isUndone] = [change, true]
  while (origin.undoes !== null) {
    const next = findChange(tx, scope, origin.undoes)
    if (!next) return
    ;[origin, isUndone] = [next, !isUndone]
  }
  if (origin.origin !== 'claude' && origin.proposedBy === null) return
  tx.update(proposals).set({ state: isUndone ? 'pending' : 'accepted' }).where(and(eq(proposals.treeId, scope.treeId), eq(proposals.changeId, origin.id))).run()
}

/** Remet les fiches comme avant un changement. « stale » si l'une d'elles a changé depuis : rien n'est écrit. */
export function undoChange(db: AppDatabase, scope: TreeScope, changeId: number): EditOutcome {
  return db.transaction(
    (tx) => {
      const change = findChange(tx, scope, changeId)
      const importId = readCurrentImport(tx, scope)?.id
      if (!change || importId === undefined) return { state: 'missing' }
      if (!isUndoable(tx, scope, change, importId)) return { state: 'stale' }
      if (change.copied && !isOwner(scope)) throw new EditError('Seul le propriétaire de l’arbre annule ou rétablit une copie.')
      const list = change.records.map(({ recordId, before, after, kept }) => ({ recordId, before: after, after: before, kept }))
      const merged = change.merged && reverseRefs(change.merged)
      const copied = change.copied && turnCopy(change.copied)
      const wasEmpty = isEmpty(tx, scope)
      const undoneBy = saveChange(tx, scope, importId, (copied?.isRemoved ? checkCopyUndo : checkUndo)(tx, scope, list), { undoes: changeId, merged, copied })
      if (copied) followCopy(tx, scope, copied, wasEmpty)
      if (merged) applyRefs(tx, scope, merged)
      followUndo(tx, scope, change)
      return { state: 'done', changeId: undoneBy }
    },
    { behavior: 'immediate' },
  )
}

// Propositions de Claude et des proches. Les quatre premières fonctions et `attachToProposal` sont les seules que la porte de Claude appelle : aucune ne touche à l'arbre.

/** Ouvre une séance de recherche. Renvoie son numéro. */
export function openSession(db: AppDatabase, { treeId, userId, seesLiving }: TreeScope, linkName: string, title: string): number {
  return db.insert(proposalSessions).values({ treeId, title, linkName, seesLiving, authorId: userId, createdAt: Date.now() }).returning({ id: proposalSessions.id }).get().id
}

/** Faux si cette connexion n'a pas accès à la séance. */
export function summarizeSession(db: AppDatabase, scope: TreeScope, sessionId: number, summary: string): boolean {
  return db.transaction(
    (tx) => {
      if (!findSession(tx, scope, sessionId)) return false
      tx.update(proposalSessions).set({ summary }).where(and(eq(proposalSessions.treeId, scope.treeId), eq(proposalSessions.id, sessionId))).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

interface QueueWords {
  noSession: string
  full: string
  decide: string
  max: number
}
const CLAUDE_QUEUE: QueueWords = {
  noSession: 'Cette séance n’existe pas. Ouvre-en une avec start_session.', max: MAX_PENDING,
  full: `Il y a déjà ${MAX_PENDING} propositions en attente dans cet arbre.`, decide: 'L’utilisateur doit d’abord en trancher.',
}
const CONTRIBUTOR_QUEUE: QueueWords = {
  noSession: 'Cette proposition n’est plus en attente.', max: MAX_CONTRIBUTED,
  full: `Tu as déjà ${MAX_CONTRIBUTED} propositions en attente dans cet arbre.`, decide: 'Le propriétaire de l’arbre doit d’abord en trancher.',
}

/** Propositions qui peuvent s'enchaîner. Au-delà, chacune demanderait de relire toutes les autres. */
const MAX_NEEDS = 40

interface SavedProposal {
  id: number
  title: string
  /** Propositions en attente à valider avant elle. */
  needs: number[]
  /** La même attendait déjà : aucune n'a été ajoutée. */
  isKnown?: true
}
function queueProposal(tx: Writer, scope: TreeScope, sessionId: number, proposal: Proposal, replaces: number | undefined, words: QueueWords): SavedProposal {
  const { treeId } = scope
  if (!findSession(tx, scope, sessionId)) throw new EditError(words.noSession)
  const book = openProposals(tx, scope)
  const before = replaces === undefined ? undefined : book.find(replaces)
  if (replaces !== undefined && (before?.state !== 'pending' || before.sessionId !== sessionId)) throw new EditError('Cette proposition n’est plus en attente dans cette séance : elle ne se remplace pas.')
  if (before && before.content.content.kind !== proposal.content.kind) throw new EditError('Une proposition se remplace par une autre de même sorte. Retire-la, puis fais-en une nouvelle.')
  if (!before && countPending(tx, scope) >= words.max) throw new EditError(`${words.full} ${words.decide}`)
  for (const id of needsOf(proposal)) {
    const one = book.find(id)
    if (!one || !findSession(tx, scope, one.sessionId)) throw new EditError(`La proposition ${id} n’existe pas.`)
  }
  const chain = inOrder(needsOf(proposal), (id) => (book.isPending(id) ? needsOf(book.find(id)!.content) : []))
  if (replaces !== undefined && chain.includes(replaces)) throw new EditError('Une proposition ne peut pas s’appuyer sur elle-même.')
  const { prepared, print, error, needs } = book.evaluate(proposal)
  if (!prepared || print === undefined) throw error!
  if (needs.length > MAX_NEEDS) throw new EditError(`Trop de propositions s’enchaînent : ${MAX_NEEDS} au plus. ${words.decide}`)

  // Claude redemande parfois la même chose : il retrouve sa proposition, au lieu d'en ajouter une deuxième.
  const twin = before ? undefined : book.twinsOf(proposal).find((one) => one.print === print && findSession(tx, scope, one.sessionId))
  if (twin) {
    const [{ content }, images] = [twin.content, imagesOf(proposal.content)]
    // Elle attendait sans image : celle-ci la complète.
    if (content.kind === 'act' && imagesOf(content).length === 0 && images.length > 0) tx.update(proposals).set({ content: { ...twin.content, content: { ...content, images: [...images] } } }).where(and(eq(proposals.treeId, treeId), eq(proposals.id, twin.id))).run()
    return { id: twin.id, title: twin.title, needs, isKnown: true }
  }

  // Une source réécrite garde les images déjà jointes, sauf si d'autres les remplacent.
  const joined = before ? imagesOf(before.content.content) : []
  const kept: Proposal = joined.length > 0 && proposal.content.kind === 'act' && !proposal.content.images ? { ...proposal, content: { ...proposal.content, images: [...joined] } } : proposal
  const row = { content: kept, title: book.titleOf(proposal.content), print, changeId: null, madeId: null, isCorrected: false }
  if (replaces !== undefined) {
    tx.update(proposals).set(row).where(and(eq(proposals.treeId, treeId), eq(proposals.id, replaces))).run()
    return { id: replaces, title: row.title, needs }
  }
  const { id } = tx.insert(proposals).values({ ...row, treeId, sessionId, state: 'pending', createdAt: Date.now() }).returning({ id: proposals.id }).get()
  return { id, title: row.title, needs }
}

/**
 * Enregistre une proposition, ou en remplace une encore en attente. Elle doit pouvoir s'appliquer à l'arbre d'aujourd'hui,
 * avec celles dont elle dépend. Lève une EditError sinon.
 */
export const saveProposal = (db: AppDatabase, scope: TreeScope, sessionId: number, proposal: Proposal, replaces?: number): SavedProposal =>
  db.transaction((tx) => queueProposal(tx, scope, sessionId, proposal, replaces, CLAUDE_QUEUE), { behavior: 'immediate' })

/** La même chose pour un proche. Ses propositions d'une même journée sont rangées ensemble : il n'a pas de séance à ouvrir. */
export function contribute(db: AppDatabase, scope: TreeScope, proposal: Proposal, replaces?: number): SavedProposal {
  if (!canPropose(scope)) throw new Error('Seul un contributeur propose depuis l’application')
  if (isLead(proposal.content)) throw new EditError('Cette proposition n’est pas valide.')
  const { treeId, userId, seesLiving } = scope
  return db.transaction(
    (tx) => {
      const now = Date.now()
      const before = replaces === undefined ? undefined : tx.select({ sessionId: proposals.sessionId }).from(proposals).where(and(eq(proposals.treeId, treeId), eq(proposals.id, replaces))).get()
      if (replaces !== undefined && !before) throw new EditError(CONTRIBUTOR_QUEUE.noSession)
      const sessionId = before?.sessionId ?? findOpenSession(tx, scope, now - DAY)
        ?? tx.insert(proposalSessions).values({ treeId, origin: 'contributor', title: '', linkName: '', seesLiving, authorId: userId, createdAt: now }).returning({ id: proposalSessions.id }).get().id
      return queueProposal(tx, scope, sessionId, proposal, replaces, CONTRIBUTOR_QUEUE)
    },
    { behavior: 'immediate' },
  )
}

/**
 * Joint des images ou des PDF, déjà rangés sur le disque, à une source encore en attente. Aucune fiche ne les cite avant sa
 * validation. Renvoie leur nombre, undefined si cette proposition n'en reçoit pas.
 */
export function attachToProposal(db: AppDatabase, scope: TreeScope, id: number, names: readonly string[]): number | undefined {
  return db.transaction(
    (tx) => {
      const one = openProposals(tx, scope).find(id)
      if (one?.state !== 'pending' || one.content.content.kind !== 'act' || !findSession(tx, scope, one.sessionId)) return undefined
      const { content } = one.content
      const images = [...(content.images ?? []), ...names]
      if (images.length > MAX_PROOFS) throw new EditError(`Une proposition porte ${MAX_PROOFS} fichiers au plus.`)
      tx.update(proposals).set({ content: { ...one.content, content: { ...content, images } } }).where(and(eq(proposals.treeId, scope.treeId), eq(proposals.id, id))).run()
      return images.length
    },
    { behavior: 'immediate' },
  )
}

/** Claude ou un proche retire de ses propositions en attente. Faux, sans rien changer, si l'une ne l'est plus ou n'est pas à lui. */
export function withdrawProposals(db: AppDatabase, scope: TreeScope, ids: readonly number[]): boolean {
  return db.transaction(
    (tx) => {
      const book = openProposals(tx, scope)
      if (!ids.every((id) => book.isPending(id) && findSession(tx, scope, book.find(id)!.sessionId))) return false
      tx.update(proposals).set({ state: 'withdrawn', decidedAt: Date.now() }).where(and(eq(proposals.treeId, scope.treeId), inArray(proposals.id, [...ids]))).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/**
 * L'utilisateur valide des propositions : toutes entrent dans l'arbre, ou aucune. `revision` est ce qu'il a sous les yeux :
 * « stale » si la proposition ou l'arbre a changé depuis. `correction` : la dernière de la liste, telle qu'il l'a corrigée.
 */
export function acceptProposals(db: AppDatabase, scope: TreeScope, list: readonly { id: number; revision: string }[], correction?: unknown): EditOutcome {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      const importId = readCurrentImport(tx, scope)?.id
      const shown = openProposals(tx, scope)
      if (importId === undefined || !list.every(({ id }) => shown.find(id))) return { state: 'missing' }
      const isSame = ({ id, revision }: { id: number; revision: string }) => shown.isPending(id) && shown.revisionOf(shown.find(id)!, shown.evaluate(shown.find(id)!.content, id)) === revision
      if (!list.every(isSame)) return { state: 'stale' }
      const ids = new Set(list.map(({ id }) => id))
      const correctedId = correction === undefined ? undefined : list.at(-1)!.id
      const order = inOrder([...ids], (id) => (shown.isPending(id) ? needsOf(shown.find(id)!.content) : [])).filter((id) => shown.isPending(id))
      const absent = order.find((id) => !ids.has(id))
      if (absent !== undefined) throw new EditError(`Valide d’abord « ${shown.find(absent)!.title} » : cette proposition s’appuie dessus.`)

      let outcome: EditOutcome = { state: 'unchanged' }
      for (const id of order) {
        // Relu à chaque fois : la précédente a changé l'arbre.
        const book = openProposals(tx, scope)
        const one = book.find(id)!
        // Une autre de la liste demandait la même chose : elle vient d'entrer avec elle.
        if (one.state !== 'pending') continue
        // Deux hypothèses semblables gardent chacune leur numéro : d'autres pistes le citent.
        const twins = one.content.content.kind === 'hypothesis' ? [] : book.twinsOf(one.content).filter((twin) => twin.id !== id && imagesOf(twin.content.content).every((name) => imagesOf(one.content.content).includes(name)))
        const content = id !== correctedId ? one.content : correctProposal(one.content, correction)
        if (!content) throw new EditError('Cette correction n’est pas valide.')
        const found = book.evaluate(content, id)
        const about = order.length > 1 ? `« ${one.title} » : ` : ''
        if (!found.prepared) throw new EditError(`${about}${found.error!.message}`)
        if (id !== correctedId && book.isStale(one, found)) {
          throw new EditError(order.length > 1 ? `« ${one.title} » ne correspond plus à l’arbre une fois les autres validées. Valide-les une par une.` : 'Cette proposition est périmée : corrige-la, ou refuse-la.')
        }
        const { records: drafts, madeId, dossier } = found.prepared
        const from = tx.select({ origin: proposalSessions.origin, authorId: proposalSessions.authorId }).from(proposalSessions).where(and(eq(proposalSessions.treeId, treeId), eq(proposalSessions.id, one.sessionId))).get()!
        if (dossier) writeCase(tx, scope, dossier.id, dossier.next)
        const changeId = dossier ? null : saveChange(tx, scope, importId, drafts, from.origin === 'claude' ? { origin: 'claude' } : { proposedBy: from.authorId })
        tx.update(proposals)
          .set({
            content, title: book.titleOf(content.content), print: found.print!, state: 'accepted', refusal: '', changeId, madeId,
            isCorrected: one.isCorrected || JSON.stringify(content) !== JSON.stringify(one.content), decidedAt: Date.now(), decidedBy: userId,
          })
          .where(and(eq(proposals.treeId, treeId), eq(proposals.id, id))).run()
        // La même chose proposée deux fois n'entre qu'une fois. Ce qui s'appuie sur l'autre retrouve la fiche ajoutée.
        if (twins.length > 0) {
          tx.update(proposals).set({ state: 'accepted', refusal: '', changeId, madeId, decidedAt: Date.now(), decidedBy: userId })
            .where(and(eq(proposals.treeId, treeId), inArray(proposals.id, twins.map((twin) => twin.id)))).run()
        }
        outcome = { state: 'done', changeId, personId: content.content.kind === 'person' ? madeId : null }
      }
      return outcome
    },
    { behavior: 'immediate' },
  )
}

/** L'utilisateur refuse des propositions, avec un motif que Claude ou le proche pourra relire. Faux, sans rien changer, si l'une n'est plus en attente. */
export function refuseProposals(db: AppDatabase, scope: TreeScope, ids: readonly number[], refusal: string): boolean {
  return db.transaction(
    (tx) => {
      const book = openProposals(tx, scope)
      if (!ids.every((id) => book.isPending(id))) return false
      tx.update(proposals).set({ state: 'refused', refusal, decidedAt: Date.now(), decidedBy: scope.userId })
        .where(and(eq(proposals.treeId, scope.treeId), inArray(proposals.id, [...ids]))).run()
      return true
    },
    { behavior: 'immediate' },
  )
}

/** Remet en attente une proposition refusée. Faux si elle ne l'est pas. */
export const reopenProposal = (db: AppDatabase, scope: TreeScope, id: number): boolean =>
  openProposals(db, scope).find(id) !== undefined && db.update(proposals).set({ state: 'pending', refusal: '', decidedAt: null, decidedBy: null })
    .where(and(eq(proposals.treeId, scope.treeId), eq(proposals.id, id), eq(proposals.state, 'refused'))).run().changes > 0

export interface StoredMedia {
  storedName: string
  size: number
}

export interface ImportedState {
  /** Personne racine, pour un premier import. */
  root?: string | undefined
  ignored: ReadonlyMap<string, readonly MissingField[]>
  /** Lieux placés à la main, pour un premier import. */
  places: readonly ManualPlace[]
}

/** Une fiche à écrire. `source` manque pour ce qui vient du fichier importé. */
interface TreeRow {
  /** null pour une fiche nouvelle. */
  id: number | null
  source?: RecordSource | undefined
}

export interface TreeContent {
  tree: ProjectedTree
  unreadable: readonly UnreadableLine[]
  /** Numéro et origine de chaque fiche de `tree`, dans le même ordre. */
  rows: readonly TreeRow[]
  /** Ce que le fichier dit d'une fiche quand l'arbre dit autre chose. `rank` : sa place dans `tree`, absente si elle n'y est pas. */
  bases: readonly { rank?: number; id: number | null; structure: GedcomStructure | null }[]
  rootId: number | null
  /** Fichiers extraits, par nom d'entrée dans l'archive. */
  media: ReadonlyMap<string, StoredMedia>
  /** Images déjà en place que l'archive n'a pas, par clé de fiche et chemin. */
  carried: ReadonlyMap<string, StoredMedia>
  /** Fichiers présents dans le dossier des photos de l'arbre. */
  photos: ReadonlySet<string>
  /** Réglages repris d'un fichier exporté par l'application. Les clés sont celles des enregistrements. */
  state: ImportedState
  import: { folder: string; fileName: string; fileHash: string; report: ImportReport }
}

export const carriedKey = (key: string, path: string) => `${key} ${path}`

/** Un invité parti sans laisser de trace ne peut plus être l'auteur. */
function authorReader(tx: Writer, fallback: string) {
  const known = new Map<string, boolean>()
  return (id: string) => {
    if (!known.has(id)) known.set(id, tx.select({ id: users.id }).from(users).where(eq(users.id, id)).get() !== undefined)
    return known.get(id) ? id : fallback
  }
}

/** Efface les fiches d'un arbre et écrit celles-ci à la place, avec tout ce qui s'y lit. Renvoie le numéro de chacune. */
function fillTree(tx: Writer, { treeId, userId }: TreeScope, tree: ProjectedTree, rows: readonly TreeRow[], photos: ReadonlySet<string>, now: number, onProgress: (done: number, total: number) => void): Map<string, number> {
  const total = tree.records.length + tree.individuals.length + tree.families.length
  let done = 0
  const advance = () => {
    if (++done % 1000 === 0 || done === total) onProgress(done, total)
  }
  tx.delete(records).where(eq(records.treeId, treeId)).run()
  tx.delete(unreadableLines).where(eq(unreadableLines.treeId, treeId)).run()
  tx.delete(importBases).where(eq(importBases.treeId, treeId)).run()

  const value = sql.placeholder
  const insertRecord = tx
    .insert(records)
    .values({
      id: value('id'), treeId, kind: value('kind'), xref: value('xref'), position: value('position'), structure: value('structure'),
      authorId: value('authorId'), origin: value('origin'), status: value('status'), createdAt: value('createdAt'),
    })
    .prepare()
  const insertIndividual = tx.insert(individuals).values({ treeId, id: value('id'), sex: value('sex'), portrait: value('portrait'), portraitOf: value('portraitOf') }).prepare()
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
      placeRaw: value('placeRaw'), place: value('place'), latitude: value('latitude'), longitude: value('longitude'), hasProof: value('hasProof'),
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
  const authorOf = authorReader(tx, userId)
  const byImport: RecordSource = { authorId: userId, origin: 'import', status: 'official', createdAt: now }
  /** Première image de chaque identifiant : un portrait cite celle d'où il vient. */
  const images = new Map<string, number>()
  const portraits = new Map<string, NonNullable<ReturnType<typeof readPortrait>>>()
  // SQLite ne redonne jamais un numéro déjà servi : un nouvel identifiant ne prend pas la place d'un ancien.
  for (const [position, { key, kind, xref = null, structure }] of tree.records.entries()) {
    const { id, source = byImport } = rows[position]!
    const { authorId, origin, status, createdAt } = source
    const { lastInsertRowid } = insertRecord.run({ id, kind, xref, position, structure, authorId: authorOf(authorId), origin, status, createdAt })
    ids.set(key, Number(lastInsertRowid))
    if (kind === 'OBJE' && xref !== null && !images.has(xref)) images.set(xref, Number(lastInsertRowid))
    const portrait = kind === 'INDI' ? readPortrait(structure) : undefined
    if (portrait && photos.has(portrait.name)) portraits.set(key, portrait)
    advance()
  }

  const saveEvents = (recordId: number, list: ProjectedTree['families'][number]['events']) =>
    list.forEach((event, position) =>
      insertEvent.run({ recordId, position, ...eventRow(event) }),
    )
  for (const individual of tree.individuals) {
    const id = idOf(individual.key)
    const portrait = portraits.get(individual.key)
    insertIndividual.run({ id, sex: individual.sex ?? null, portrait: portrait?.name ?? null, portraitOf: images.get(portrait?.source ?? '') ?? null })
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
  for (const { record, individual } of tree.associations) {
    tx.insert(associations).values({ treeId, recordId: idOf(record), individualId: idOf(individual) }).run()
  }
  return ids
}

/** Reprend les réglages d'un fichier exporté par l'application. Ceux d'une personne déjà dans l'arbre ne changent pas. Renvoie la racine. */
function restoreState(tx: Writer, { treeId, userId }: TreeScope, { state, tree, rows, rootId }: TreeContent, ids: ReadonlyMap<string, number>, now: number): number | null {
  const { root, ignored, places } = state
  const base = { treeId, authorId: userId, origin: 'import', status: 'official', createdAt: now } as const
  const isKept = new Set(tree.records.filter((_, rank) => rows[rank]!.id !== null).map(({ key }) => key))
  const people = new Map(tree.individuals.map(({ key }) => [key, ids.get(key)!]))
  for (const [key, fields] of ignored) {
    const individualId = isKept.has(key) ? undefined : people.get(key)
    if (individualId !== undefined) for (const field of new Set(fields)) tx.insert(exemptions).values({ ...base, individualId, field }).run()
  }
  const cited = new Set(tx.select({ place: events.place }).from(events).where(eq(events.treeId, treeId)).groupBy(events.place).all().map(({ place }) => place))
  for (const { place, latitude, longitude, isApproximate } of places) {
    if (cited.has(place)) tx.insert(placePositions).values({ ...base, place, latitude, longitude, isApproximate }).onConflictDoNothing().run()
  }
  return rootId ?? (root === undefined ? null : (people.get(root) ?? null))
}

/** Remplace tout le contenu d'un arbre, en une seule transaction. L'état d'avant reste à part : on peut y revenir jusqu'au prochain import. */
export function replaceTreeContent(
  db: AppDatabase,
  scope: TreeScope,
  content: TreeContent,
  onProgress: (done: number, total: number) => void = () => {},
): void {
  const { treeId, userId } = scope
  const { tree, rows, media, carried, photos } = content
  const now = Date.now()

  db.transaction(
    (tx) => {
      const before = readCurrentImport(tx, scope)
      if (before) {
        const snapshot = { importId: before.id, ...packState(tx, scope), createdAt: now }
        tx.insert(treeSnapshots).values({ treeId, ...snapshot }).onConflictDoUpdate({ target: treeSnapshots.treeId, set: snapshot }).run()
      }
      // Effacées avec les anciennes fiches, elles reviennent sur les personnes retrouvées.
      const marks = tx.select().from(exemptions).where(eq(exemptions.treeId, treeId)).all()
      const ids = fillTree(tx, scope, tree, rows, photos, now, onProgress)
      const people = new Set(tree.individuals.map(({ key }) => ids.get(key)!))
      for (const mark of marks) if (people.has(mark.individualId)) tx.insert(exemptions).values(mark).run()
      const photoOf = new Map(tree.records.flatMap(({ key, structure }) => (structure.tag === 'OBJE' ? photoFiles(structure).map(({ path, name }): [string, string] => [carriedKey(key, path), name]) : [])))
      for (const { record, position, path, archivePath } of tree.media) {
        const photo = photoOf.get(carriedKey(record, path))
        const stored = photo !== undefined && photos.has(photo) ? { storedName: photo } : (carried.get(carriedKey(record, path)) ?? (archivePath === undefined ? undefined : media.get(archivePath)))
        const state = stored ? 'stored' : archivePath === undefined ? 'external' : 'missing'
        tx.insert(mediaFiles).values({ treeId, recordId: ids.get(record)!, position, path, state, ...stored }).run()
      }
      const rootId = restoreState(tx, scope, content, ids, now)
      for (const { rank, id, structure } of content.bases) {
        const recordId = rank === undefined ? (id ?? reserveId(tx, scope)) : ids.get(tree.records[rank]!.key)!
        tx.insert(importBases).values({ treeId, recordId, structure }).run()
      }
      for (const { line, text } of content.unreadable) tx.insert(unreadableLines).values({ treeId, line, text }).run()

      tx.insert(imports).values({ treeId, ...content.import, authorId: userId, createdAt: content.import.report.importedAt }).run()
      tx.update(trees).set({ rootId, updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
    },
    { behavior: 'immediate' },
  )
}

/** Numéro qui ne servira à aucune autre fiche. */
function reserveId(tx: Writer, { treeId, userId }: TreeScope): number {
  const { id } = tx.insert(records)
    .values({ treeId, kind: 'NOTE', position: -1, structure: { tag: 'NOTE', children: [], line: 0, lineCount: 0 }, authorId: userId, origin: 'import', status: 'official', createdAt: 0 })
    .returning({ id: records.id }).get()
  tx.delete(records).where(and(eq(records.treeId, treeId), eq(records.id, id))).run()
  return id
}

/**
 * Remet un arbre comme il était avant son dernier réimport. Les modifications faites depuis sont effacées, celles d'avant
 * s'annulent de nouveau. Faux s'il n'y a pas d'état à reprendre.
 */
export function restoreTree(db: AppDatabase, scope: TreeScope, photos: ReadonlySet<string>, onProgress: (done: number, total: number) => void = () => {}): boolean {
  const { treeId, userId } = scope
  return db.transaction(
    (tx) => {
      const snapshot = readSnapshot(tx, scope)
      if (!snapshot) return false
      const { importId, state } = snapshot
      const now = Date.now()
      const authorOf = authorReader(tx, userId)
      const tree = projectTree({ records: state.records.map(({ structure }) => structure) })
      fillTree(tx, scope, tree, state.records.map(({ id, authorId, origin, status, createdAt }) => ({ id, source: { authorId, origin, status, createdAt } })), photos, now, onProgress)
      for (const mark of state.exemptions) tx.insert(exemptions).values({ ...mark, treeId, authorId: authorOf(mark.authorId) }).run()
      for (const { recordId, position, path, state: fileState, storedName, size } of state.media) {
        tx.insert(mediaFiles).values({ treeId, recordId, position, path, state: fileState, storedName, size }).run()
      }
      for (const { recordId, structure } of state.bases) tx.insert(importBases).values({ treeId, recordId, structure }).run()
      for (const { line, text } of state.unreadable) tx.insert(unreadableLines).values({ treeId, line, text }).run()
      // Une fusion faite depuis est défaite, dans l'ordre inverse. Les informations ignorées viennent de l'état repris.
      const merges = tx.select({ merged: changes.merged }).from(changes)
        .where(and(eq(changes.treeId, treeId), gt(changes.importId, importId), isNotNull(changes.merged))).orderBy(desc(changes.id)).all()
      for (const { merged } of merges) if (merged) applyRefs(tx, scope, { ...reverseRefs(merged), marks: { removed: [], added: [] } })
      const forgotten = tx.select({ id: changes.id }).from(changes).where(and(eq(changes.treeId, treeId), gt(changes.importId, importId)))
      // Leur validation est effacée avec elles.
      const isForgotten = and(eq(proposals.treeId, treeId), inArray(proposals.changeId, forgotten))
      tx.update(proposals).set({ state: 'pending' }).where(and(isForgotten, eq(proposals.state, 'accepted'))).run()
      tx.update(proposals).set({ changeId: null, madeId: null }).where(isForgotten).run()
      tx.delete(changes).where(and(eq(changes.treeId, treeId), gt(changes.importId, importId))).run()
      tx.delete(imports).where(and(eq(imports.treeId, treeId), gt(imports.id, importId))).run()
      tx.delete(treeSnapshots).where(eq(treeSnapshots.treeId, treeId)).run()
      tx.update(trees).set({ rootId: state.rootId, updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
      return true
    },
    { behavior: 'immediate' },
  )
}
