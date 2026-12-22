import { randomUUID } from 'node:crypto'
import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lte, max, ne, notExists, notInArray, sql } from 'drizzle-orm'
import type { Contact } from '../../core/account.ts'
import { applyActEdit, type ActEdit } from '../../core/act-entry.ts'
import { applyEdit, EditError, rebuild, type RecordEdit } from '../../core/edit.ts'
import type { ManualPlace } from '../../core/gedcom/app-lines.ts'
import { childOf, type GedcomStructure, type UnreadableLine } from '../../core/gedcom/model.ts'
import { associatesOf, readRecord, type PersonEvent, type ProjectedTree } from '../../core/gedcom/project.ts'
import type { Position } from '../../core/gazetteer.ts'
import type { MissingField } from '../../core/missing.ts'
import {
  addPhotoLink, newPhotoRecord, photoFiles, readPortrait, removePhotoLink, restoreAlbum, setCaption, setPortrait, type Crop, type PhotoEdit,
} from '../../core/photos.ts'
import { applyRelativeEdit, type NewPerson, type RelativeEdit } from '../../core/relatives.ts'
import { INVITATION_DAYS, type ShareInput } from '../../core/sharing.ts'
import { searchKey } from '../../core/text.ts'
import type { ImportReport, TreeInput } from '../../core/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import {
  accounts,
  associations,
  changeRecords,
  changes,
  events,
  exemptions,
  familyMembers,
  imports,
  individuals,
  mediaFiles,
  names,
  placePositions,
  records,
  sessions,
  settings,
  shares,
  trees,
  unreadableLines,
  users,
  verifications,
  type KeptRecord,
} from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { findChange, isUndoable, revisionOf } from './history.ts'
import { readKeptActRecords } from './kept-acts.ts'
import { findPhoto, readAlbums, readImagePath, readPhotoRecords } from './photos.ts'
import { hasIndividual, hasOwnSpace, OWNER_ID, readAddedOwners, readCurrentImport, readOwnerEmails, readUserByEmail, readVersion, SETTINGS } from './queries.ts'
import { findRecord, findXref, linkPrint, memberRank, openRecordStore, readFamilyLinks } from './record-store.ts'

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

/** Un compte Google ne sert plus à ouvrir cet espace, et ses appareils sont déconnectés. */
function disconnectGoogle(tx: Writer, userId: string): void {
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

/** Ouvre un arbre à une adresse, ou change son accès s'il existe. Faux si c'est celle de qui invite. */
export function inviteGuest(db: AppDatabase, { treeId, userId: hostId }: TreeScope, email: string, { role, seesLiving }: ShareInput): boolean {
  return db.transaction(
    (tx) => {
      const now = Date.now()
      const known = readUserByEmail(tx, email)
      if (known?.id === hostId) return false
      const userId = known?.id ?? randomUUID()
      // Le compte existe d'avance : personne ne peut en créer un en se connectant.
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
    for (const [position, { path, name }] of photoFiles(structure).entries()) {
      tx.insert(mediaFiles).values({ treeId, recordId, position, path, state: 'stored', storedName: name }).run()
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
function insertRecord(tx: Writer, { treeId, userId }: TreeScope, recordId: number, structure: GedcomStructure, kept: KeptRecord | null | undefined): void {
  const last = tx.select({ position: max(records.position) }).from(records).where(eq(records.treeId, treeId)).get()?.position ?? -1
  const base = kept ?? { position: last + 1, authorId: userId, origin: 'manual', status: 'official', createdAt: Date.now(), marks: [] }
  const known = new Map<string, boolean>()
  /** Un invité parti sans laisser de trace ne peut plus être l'auteur. */
  const authorOf = (id: string) => {
    if (!known.has(id)) known.set(id, tx.select({ id: users.id }).from(users).where(eq(users.id, id)).get() !== undefined)
    return known.get(id) ? id : userId
  }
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
function saveChange(tx: Writer, scope: TreeScope, importId: number, list: readonly RecordChange[], undoes: number | null = null): number {
  const { treeId, userId } = scope
  const now = Date.now()
  const { id } = tx.insert(changes)
    .values({ treeId, importId, undoes, authorId: userId, origin: 'manual', status: 'official', createdAt: now })
    .returning({ id: changes.id }).get()

  const members = new Map([...touchedFamilies(tx, scope, list)].map((familyId) => [familyId, clearMembers(tx, scope, familyId)]))
  const removed = new Map<number, KeptRecord>()
  for (const { recordId, after } of list) if (after === null) removed.set(recordId, removeRecord(tx, scope, recordId))
  for (const { recordId, before, after, kept } of list) if (before === null && after !== null) insertRecord(tx, scope, recordId, after, kept)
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

export type EditOutcome = { state: 'missing' | 'stale' | 'unchanged' } | { state: 'done'; changeId: number; personId?: number | null; actId?: number }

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
      if (tx.select({ id: individuals.id }).from(individuals).where(eq(individuals.treeId, scope.treeId)).limit(1).get()) return { state: 'stale' }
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

/** Remet les fiches comme avant un changement. « stale » si l'une d'elles a changé depuis : rien n'est écrit. */
export function undoChange(db: AppDatabase, scope: TreeScope, changeId: number): EditOutcome {
  return db.transaction(
    (tx) => {
      const change = findChange(tx, scope, changeId)
      const importId = readCurrentImport(tx, scope)?.id
      if (!change || importId === undefined) return { state: 'missing' }
      if (!isUndoable(tx, scope, change, importId)) return { state: 'stale' }
      const list = change.records.map(({ recordId, before, after, kept }) => ({ recordId, before: after, after: before, kept }))
      return { state: 'done', changeId: saveChange(tx, scope, importId, checkUndo(tx, scope, list), changeId) }
    },
    { behavior: 'immediate' },
  )
}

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
  /** Personnes dont le portrait est rangé avec les photos de l'arbre. */
  portraits: ReadonlySet<string>
}

export interface TreeContent {
  tree: ProjectedTree
  unreadable: readonly UnreadableLine[]
  /** Identifiant interne à reprendre, par clé d'enregistrement. */
  keptIds: ReadonlyMap<string, number>
  rootId: number | null
  /** Fichiers extraits, par nom d'entrée dans l'archive. */
  media: ReadonlyMap<string, StoredMedia>
  /** Réglages repris d'un fichier exporté par l'application. Les clés sont celles des enregistrements. */
  state?: ImportedState | undefined
  import: { folder: string; fileName: string; fileHash: string; report: ImportReport }
}

/** Actes, photos et portraits d'un arbre, lus avant qu'un import efface ses fiches. */
function takeAdditions(tx: Writer, scope: TreeScope) {
  const albums = readAlbums(tx, scope)
  const photos = readPhotoRecords(tx, scope)
  const own = new Set(photos.map(({ xref }) => xref))
  // Une image importée se retrouve par son nom de fichier : son identifiant peut changer d'un export à l'autre.
  const sources = albums.flatMap(({ album }) => album.portrait?.source ?? []).filter((xref) => !own.has(xref))
  return { acts: readKeptActRecords(tx, scope), albums, photos, paths: new Map(sources.map((xref) => [xref, readImagePath(tx, scope, xref)])) }
}

/**
 * Remet les photos et les portraits sur les personnes retrouvées, une fois les nouvelles fiches en place. Les actes reviennent
 * avec leur dépôt et leurs images, mais ce qu'ils appuyaient est remplacé par le fichier : ils sont de nouveau à rattacher.
 */
function restoreAdditions(tx: Writer, scope: TreeScope, { acts, albums, photos, paths }: ReturnType<typeof takeAdditions>, people: ReadonlySet<number>): void {
  const { treeId } = scope
  const store = openRecordStore(tx, scope)
  const kept = albums.filter(({ personId }) => people.has(personId))
  const cited = new Set([
    ...kept.flatMap(({ album }) => album.links.map(({ pointer }) => pointer)),
    ...acts.flatMap(({ act }) => act.structure.children.flatMap(({ tag, pointer }) => (tag === 'OBJE' ? [pointer] : []))),
  ])
  const renamed = new Map<string, string>()
  let position = tx.select({ last: max(records.position) }).from(records).where(eq(records.treeId, treeId)).get()?.last ?? -1
  for (const photo of photos) {
    if (photo.xref === null || !cited.has(photo.xref)) continue
    // Le nouveau fichier peut utiliser le même identifiant.
    const xref = store.idOf(photo.xref) === undefined ? photo.xref : store.freeXref('OBJE', photo.id)
    renamed.set(photo.xref, xref)
    const structure = { ...photo.structure, xref }
    tx.insert(records).values({ ...photo, xref, structure, position: ++position }).run()
    saveRecord(tx, scope, photo.id, structure)
  }
  const freshXref = (kind: 'SOUR' | 'REPO', { id, xref }: { id: number; xref: string | null }) =>
    (xref !== null && store.idOf(xref) === undefined ? xref : store.freeXref(kind, id))
  const insert = (row: (typeof acts)[number]['act'], structure: GedcomStructure) =>
    tx.insert(records).values({ ...row, xref: structure.xref!, structure, position: ++position }).run()
  /** Dépôt de même nom dans le nouveau fichier. Sinon, l'ancien revient. */
  const repositoryFor = (row: NonNullable<(typeof acts)[number]['repository']>): string => {
    const key = searchKey(childOf(row.structure, 'NAME')?.payload ?? '')
    const known = store.repositories().find(({ name }) => searchKey(name) === key)
    if (known) return known.xref
    const xref = freshXref('REPO', row)
    insert(findRecord(tx, scope, row.id) ? { ...row, id: store.reserve('REPO').id } : row, { ...row.structure, xref })
    return xref
  }
  for (const { act, repository } of acts) {
    // Le nouveau fichier contient déjà cet acte.
    if (findRecord(tx, scope, act.id)) continue
    const links = act.structure.children.flatMap((child, at): [number, GedcomStructure | null][] => {
      if (child.tag === 'REPO') return repository ? [[at, { ...child, pointer: repositoryFor(repository) }]] : []
      if (child.tag !== 'OBJE') return []
      const image = child.pointer === undefined ? undefined : renamed.get(child.pointer)
      return [[at, image === undefined ? null : { ...child, pointer: image }]]
    })
    insert(act, { ...rebuild(act.structure, new Map(links)), xref: freshXref('SOUR', act) })
  }
  for (const { personId, album } of kept) {
    const { structure } = findRecord(tx, scope, personId)!
    const imageWith = (path: string | undefined) =>
      path === undefined ? undefined : structure.children.find(({ tag, pointer }) => tag === 'OBJE' && pointer !== undefined && readImagePath(tx, scope, pointer) === path)?.pointer
    saveRecord(tx, scope, personId, restoreAlbum(structure, album, (xref) => renamed.get(xref) ?? imageWith(paths.get(xref))))
  }
}

/** Reprend les réglages d'un fichier exporté par l'application. Ceux d'une personne déjà dans l'arbre ne changent pas. Renvoie la racine. */
function restoreState(tx: Writer, scope: TreeScope, { state, tree, keptIds, rootId }: TreeContent, ids: ReadonlyMap<string, number>, now: number): number | null {
  const { treeId, userId } = scope
  const { root, ignored, places, portraits } = state!
  const base = { treeId, authorId: userId, origin: 'import', status: 'official', createdAt: now } as const
  for (const { key, structure } of tree.records) if (portraits.has(key)) saveRecord(tx, scope, ids.get(key)!, structure)
  const people = new Map(tree.individuals.map(({ key }) => [key, ids.get(key)!]))
  for (const [key, fields] of ignored) {
    const individualId = keptIds.has(key) ? undefined : people.get(key)
    if (individualId !== undefined) for (const field of new Set(fields)) tx.insert(exemptions).values({ ...base, individualId, field }).run()
  }
  const cited = new Set(tx.select({ place: events.place }).from(events).where(eq(events.treeId, treeId)).groupBy(events.place).all().map(({ place }) => place))
  for (const { place, latitude, longitude, isApproximate } of places) {
    if (cited.has(place)) tx.insert(placePositions).values({ ...base, place, latitude, longitude, isApproximate }).onConflictDoNothing().run()
  }
  return rootId ?? (root === undefined ? null : (people.get(root) ?? null))
}

/** Remplace tout le contenu d'un arbre, en une seule transaction. */
export function replaceTreeContent(
  db: AppDatabase,
  scope: TreeScope,
  content: TreeContent,
  onProgress: (done: number, total: number) => void = () => {},
): void {
  const { treeId, userId } = scope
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
      const additions = takeAdditions(tx, scope)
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
      // SQLite ne redonne jamais un numéro déjà servi : un nouvel identifiant ne prend pas la place d'un ancien.
      for (const [position, { key, kind, xref = null, structure }] of tree.records.entries()) {
        const id = keptIds.get(key) ?? null
        const { lastInsertRowid } = insertRecord.run({ id, kind, xref, position, structure })
        ids.set(key, Number(lastInsertRowid))
        advance()
      }

      const saveEvents = (recordId: number, list: ProjectedTree['families'][number]['events']) =>
        list.forEach((event, position) =>
          insertEvent.run({ recordId, position, ...eventRow(event) }),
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
      const rootId = content.state ? restoreState(tx, scope, content, ids, now) : content.rootId
      restoreAdditions(tx, scope, additions, people)
      for (const { line, text } of content.unreadable) tx.insert(unreadableLines).values({ treeId, line, text }).run()

      tx.insert(imports).values({ treeId, ...content.import, authorId: userId, createdAt: content.import.report.importedAt }).run()
      tx.update(trees).set({ rootId, updatedAt: now, updatedBy: userId }).where(eq(trees.id, treeId)).run()
    },
    { behavior: 'immediate' },
  )
}
