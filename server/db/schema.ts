import { sql } from 'drizzle-orm'
import { blob, check, foreignKey, index, integer, primaryKey, real, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { SHARE_BRANCH_KINDS } from '../../core/branch.ts'
import { CASE_STATES, type Clue, type Hypothesis } from '../../core/cases.ts'
import type { CheckRule, Limits } from '../../core/checks.ts'
import type { CopyCounts } from '../../core/copy-people.ts'
import type { DateKind } from '../../core/dates.ts'
import { EXPORT_FORMATS } from '../../core/gedcom/export.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { READING_RESULTS, type ReadingKind } from '../../core/journal.ts'
import { MISSING_FIELDS, type MissingField } from '../../core/missing.ts'
import { PROPOSAL_ORIGINS, PROPOSAL_STATES, type Proposal } from '../../core/proposals.ts'
import { LINK_STATES } from '../../core/same-person.ts'
import { SHARE_ROLES } from '../../core/sharing.ts'
import { TREE_STATUSES, type ImportReport, type TreeColor } from '../../core/trees.ts'

/**
 * Chaque table de données d'arbre porte `tree_id`. Les clés étrangères le
 * reprennent : une ligne ne peut pas viser celle d'un autre arbre.
 *
 * `records` garde chaque enregistrement GEDCOM complet, tags inconnus compris.
 * Les tables `individuals`, `names`, `events`, `family_members`, `associations` et `media_files`
 * en sont une lecture, faite par core/gedcom/project.ts.
 */

export const users = sqliteTable('users', {
  id: text().primaryKey(),
  name: text().notNull(),
  /** Adresse Google qui peut ouvrir ce compte. Absente sans connexion, et pour un ancien invité. */
  email: text().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
})

const userId = () =>
  text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' })
const authDates = () => ({
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

// Tables de la connexion, écrites par Better Auth. Elles ne contiennent aucune donnée d'arbre.

export const sessions = sqliteTable(
  'sessions',
  {
    id: text().primaryKey(),
    userId: userId(),
    token: text().notNull().unique(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    ...authDates(),
  },
  (table) => [index('sessions_user').on(table.userId)],
)

/** Compte Google relié. `accountId` est son identifiant stable. Les jetons de Google ne sont pas gardés. */
export const accounts = sqliteTable(
  'accounts',
  {
    id: text().primaryKey(),
    userId: userId(),
    providerId: text('provider_id').notNull(),
    accountId: text('account_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
    scope: text(),
    password: text(),
    /** Adresse du compte Google au moment où il a été relié. */
    email: text(),
    ...authDates(),
  },
  (table) => [
    unique('accounts_provider').on(table.providerId, table.accountId),
    // Un invité n'a qu'un compte Google. Le propriétaire peut en relier un second, le temps d'en changer : server/auth/auth.ts le contrôle.
    uniqueIndex('accounts_guest').on(table.userId, table.providerId).where(sql`user_id <> 'local'`),
  ],
)

/** Connexions en cours et liens de secours, à usage unique. */
export const verifications = sqliteTable(
  'verifications',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    ...authDates(),
  },
  (table) => [index('verifications_identifier').on(table.identifier)],
)

export const trees = sqliteTable(
  'trees',
  {
    // Jamais réutilisé, même après une suppression.
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    color: text().$type<TreeColor>().notNull(),
    status: text({ enum: TREE_STATUSES }).notNull(),
    ownerId: text('owner_id').notNull().references(() => users.id),
    /** Individu racine (Sosa 1). Sans clé étrangère, qui serait circulaire : le service d'écriture le vérifie. */
    rootId: integer('root_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    updatedBy: text('updated_by').notNull().references(() => users.id),
  },
  (table) => [index('trees_owner').on(table.ownerId)],
)

const treeId = () =>
  integer('tree_id')
    .notNull()
    .references(() => trees.id, { onDelete: 'cascade' })

/** Accès d'un invité à un arbre. Le propriétaire n'y figure pas. */
export const shares = sqliteTable(
  'shares',
  {
    treeId: treeId(),
    userId: userId(),
    role: text({ enum: SHARE_ROLES }).notNull(),
    seesLiving: integer('sees_living', { mode: 'boolean' }).notNull(),
    /** Fermé aux invités d'avant ce choix : un fichier téléchargé ne se reprend pas. */
    canDownload: integer('can_download', { mode: 'boolean' }).notNull().default(false),
    /** Seule branche ouverte, à partir de cette personne. null : tout l'arbre. */
    branchKind: text('branch_kind', { enum: SHARE_BRANCH_KINDS }),
    /** Sans clé étrangère : si la personne quitte l'arbre, la branche doit rester une branche, vide. */
    branchPersonId: integer('branch_person_id'),
    /** Fin de l'invitation, tant que l'invité ne s'est jamais connecté. Sans effet ensuite. */
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.userId] }),
    index('shares_user').on(table.userId),
    check('shares_role', sql`${table.role} in ('reader', 'contributor', 'editor')`),
  ],
)

/** Fichiers téléchargés par des invités. Un invité effacé y reste sans son adresse : service d'écriture, `forgetGuest`. */
export const downloads = sqliteTable(
  'downloads',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    userId: text('user_id').notNull().references(() => users.id),
    /** Le même fichier pris deux fois ne compte qu'une fois. */
    exportId: text('export_id').notNull().unique(),
    format: text({ enum: [...EXPORT_FORMATS, 'pdf'] }).notNull(),
    isBranch: integer('is_branch', { mode: 'boolean' }).notNull(),
    seesLiving: integer('sees_living', { mode: 'boolean' }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('downloads_tree').on(table.treeId, table.createdAt)],
)

/** Connexions de Claude. Le jeton n'est jamais gardé, seulement son empreinte : lire la base ne permet pas de s'en servir. */
export const claudeTokens = sqliteTable(
  'claude_tokens',
  {
    id: text().primaryKey(),
    userId: userId(),
    name: text().notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    lastUsedAt: integer('last_used_at'),
  },
  (table) => [index('claude_tokens_user').on(table.userId)],
)

/** Arbres ouverts à une connexion de Claude. Un arbre qui n'y figure pas lui reste fermé. */
export const claudeTokenTrees = sqliteTable(
  'claude_token_trees',
  {
    treeId: treeId(),
    tokenId: text('token_id').notNull().references(() => claudeTokens.id, { onDelete: 'cascade' }),
    seesLiving: integer('sees_living', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.treeId, table.tokenId] }), index('claude_token_trees_token').on(table.tokenId)],
)

/**
 * Jetons donnés à claude.ai pour une de ces connexions : un jeton d'accès court, et un autre pour le renouveler. Là aussi,
 * seules les empreintes sont gardées. Couper la connexion les efface tous.
 */
export const claudeGrants = sqliteTable(
  'claude_grants',
  {
    hash: text().primaryKey(),
    tokenId: text('token_id').notNull().references(() => claudeTokens.id, { onDelete: 'cascade' }),
    kind: text({ enum: ['access', 'refresh'] }).notNull(),
    expiresAt: integer('expires_at').notNull(),
    /** Un jeton de renouvellement ne sert qu'une fois. Gardé un temps, pour reconnaître une copie volée. */
    replacedAt: integer('replaced_at'),
  },
  (table) => [index('claude_grants_token').on(table.tokenId), check('claude_grants_kind', sql`${table.kind} in ('access', 'refresh')`)],
)

/** Réglages de l'application entière. */
export const settings = sqliteTable('settings', { key: text().primaryKey(), value: text().notNull() })

/** Un import réussi. Le plus récent est celui en place. */
export const imports = sqliteTable(
  'imports',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    /** Nom du dossier qui contient le fichier d'origine et les médias. */
    folder: text().notNull().unique(),
    fileName: text('file_name').notNull(),
    fileHash: text('file_hash').notNull(),
    report: text({ mode: 'json' }).$type<ImportReport>().notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('imports_tree').on(table.treeId)],
)

export const records = sqliteTable(
  'records',
  {
    /** Identifiant interne stable, distinct de celui du GEDCOM. */
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    kind: text().notNull(),
    xref: text(),
    /** Rang dans le fichier. */
    position: integer().notNull(),
    structure: text({ mode: 'json' }).$type<GedcomStructure>().notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    unique('records_tree_id').on(table.treeId, table.id),
    index('records_tree_xref').on(table.treeId, table.xref),
    index('records_tree_kind').on(table.treeId, table.kind, table.position),
    check('records_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('records_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

export const individuals = sqliteTable(
  'individuals',
  {
    treeId: treeId(),
    id: integer().notNull(),
    sex: text(),
    /** Fichier du portrait, dans le dossier des photos de l'arbre. */
    portrait: text(),
    /** Image d'où il vient : le masquage des personnes vivantes en dépend. null si elle n'est plus dans l'arbre. */
    portraitOf: integer('portrait_of'),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.id] }),
    foreignKey({ columns: [table.treeId, table.id], foreignColumns: [records.treeId, records.id] }).onDelete('cascade'),
  ],
)

export const names = sqliteTable(
  'names',
  {
    treeId: treeId(),
    individualId: integer('individual_id').notNull(),
    position: integer().notNull(),
    type: text(),
    raw: text().notNull(),
    given: text().notNull(),
    surname: text().notNull(),
    key: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.individualId, table.position] }),
    foreignKey({
      columns: [table.treeId, table.individualId],
      foreignColumns: [individuals.treeId, individuals.id],
    }).onDelete('cascade'),
  ],
)

export const familyMembers = sqliteTable(
  'family_members',
  {
    treeId: treeId(),
    familyId: integer('family_id').notNull(),
    individualId: integer('individual_id').notNull(),
    role: text({ enum: ['partner', 'child'] }).notNull(),
    /** Ordre dans la famille. */
    position: integer().notNull(),
    side: text({ enum: ['HUSB', 'WIFE'] }),
    pedigree: text(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.familyId, table.role, table.individualId] }),
    index('family_members_individual').on(table.treeId, table.individualId),
    foreignKey({ columns: [table.treeId, table.familyId], foreignColumns: [records.treeId, records.id] }).onDelete('cascade'),
    foreignKey({
      columns: [table.treeId, table.individualId],
      foreignColumns: [individuals.treeId, individuals.id],
    }).onDelete('cascade'),
  ],
)

/** Personnes citées par la fiche d'une autre personne ou d'une famille : témoins, parrains, voisins… */
export const associations = sqliteTable(
  'associations',
  {
    treeId: treeId(),
    recordId: integer('record_id').notNull(),
    individualId: integer('individual_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.individualId, table.recordId] }),
    foreignKey({ columns: [table.treeId, table.recordId], foreignColumns: [records.treeId, records.id] }).onDelete('cascade'),
    foreignKey({
      columns: [table.treeId, table.individualId],
      foreignColumns: [individuals.treeId, individuals.id],
    }).onDelete('cascade'),
  ],
)

/** Événements et attributs d'une personne ou d'une famille, métiers compris. « NO » : le fichier dit que `value` n'a pas eu lieu. */
export const events = sqliteTable(
  'events',
  {
    treeId: treeId(),
    recordId: integer('record_id').notNull(),
    position: integer().notNull(),
    tag: text().notNull(),
    type: text(),
    value: text(),
    valueKey: text('value_key'),
    dateRaw: text('date_raw'),
    datePhrase: text('date_phrase'),
    dateKind: text('date_kind').$type<DateKind>(),
    /** Bornes en jours juliens. */
    dateMin: integer('date_min'),
    dateMax: integer('date_max'),
    placeRaw: text('place_raw'),
    place: text(),
    /** Coordonnées du fichier. */
    latitude: real(),
    longitude: real(),
    /** Une source ou une image est citée, directement ou dans une note. */
    hasProof: integer('has_proof', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.recordId, table.position] }),
    foreignKey({ columns: [table.treeId, table.recordId], foreignColumns: [records.treeId, records.id] }).onDelete('cascade'),
  ],
)

/** Informations ignorées à la main, parce qu'introuvables ou sans objet. Le service d'écriture les remet en place après un réimport. */
export const exemptions = sqliteTable(
  'exemptions',
  {
    treeId: treeId(),
    individualId: integer('individual_id').notNull(),
    field: text({ enum: MISSING_FIELDS }).notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.individualId, table.field] }),
    foreignKey({
      columns: [table.treeId, table.individualId],
      foreignColumns: [individuals.treeId, individuals.id],
    }).onDelete('cascade'),
    check('exemptions_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('exemptions_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/** Position d'un lieu choisie à la main sur la carte, par texte de lieu nettoyé. Elle survit à un réimport. */
export const placePositions = sqliteTable(
  'place_positions',
  {
    treeId: treeId(),
    place: text().notNull(),
    latitude: real().notNull(),
    longitude: real().notNull(),
    /** Vide pour les positions enregistrées avant ce choix : le texte du lieu décide. */
    isApproximate: integer('is_approximate', { mode: 'boolean' }),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.place] }),
    check('place_positions_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('place_positions_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/**
 * Journal de recherche : un registre lu, même sans résultat. Privé : aucune route d'invité, aucun export et aucune réponse à
 * Claude ne le lit. Les personnes cherchées n'ont pas de lien vers `individuals` : il survit ainsi à un réimport.
 */
export const readings = sqliteTable(
  'readings',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    kinds: text({ mode: 'json' }).$type<ReadingKind[]>().notNull(),
    place: text().notNull(),
    /** Années du registre, bornes comprises. */
    from: integer('year_from'),
    to: integer('year_to'),
    repository: text().notNull(),
    callNumber: text('call_number').notNull(),
    register: text().notNull(),
    views: text().notNull(),
    link: text().notNull(),
    result: text({ enum: READING_RESULTS }).notNull(),
    note: text().notNull(),
    /** Vide : tout l'arbre. */
    personIds: text('person_ids', { mode: 'json' }).$type<number[]>().notNull(),
    /** Jour de la lecture, « 2026-12-23 ». */
    readOn: text('read_on').notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('readings_tree').on(table.treeId, table.readOn),
    check('readings_result', sql`${table.result} in ('nothing', 'found', 'partial', 'unavailable')`),
    check('readings_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('readings_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/**
 * Dossiers d'énigme. Privés comme le journal de recherche : aucune route d'invité ni aucun export ne les lit. Claude les lit par la
 * connexion de leur propriétaire, sans ceux qui parlent d'une personne qu'elle ne voit pas. `individuals` n'est pas visé : ils
 * survivent ainsi à un réimport.
 */
export const cases = sqliteTable(
  'cases',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    question: text().notNull(),
    state: text({ enum: CASE_STATES }).notNull(),
    note: text().notNull(),
    personIds: text('person_ids', { mode: 'json' }).$type<number[]>().notNull(),
    /** Un numéro négatif est celui de la proposition de Claude validée par le propriétaire. */
    hypotheses: text({ mode: 'json' }).$type<Hypothesis[]>().notNull(),
    clues: text({ mode: 'json' }).$type<Clue[]>().notNull(),
    /** Augmente à chaque écriture. */
    revision: integer().notNull().default(1),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('cases_tree').on(table.treeId, table.updatedAt),
    check('cases_state', sql`${table.state} in ('open', 'paused', 'solved')`),
    check('cases_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('cases_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/**
 * Contrôles de cohérence jugés normaux. `print` est l'empreinte des dates comparées : si l'une change, le point revient.
 * `individuals` n'est pas visé : ils survivent ainsi à un réimport.
 */
export const checkExceptions = sqliteTable(
  'check_exceptions',
  {
    treeId: treeId(),
    rule: text().$type<CheckRule>().notNull(),
    personIds: text('person_ids', { mode: 'json' }).$type<number[]>().notNull(),
    print: text().notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.rule, table.personIds, table.print] }),
    check('check_exceptions_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('check_exceptions_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/**
 * Deux fiches que l'utilisateur sait être deux personnes : elles ne sont plus proposées comme doublon. `individuals` n'est pas
 * visé : elles survivent ainsi à un réimport.
 */
export const duplicateExceptions = sqliteTable(
  'duplicate_exceptions',
  {
    treeId: treeId(),
    /** Le plus petit des deux numéros. */
    firstId: integer('first_id').notNull(),
    secondId: integer('second_id').notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.firstId, table.secondId] }),
    check('duplicate_exceptions_order', sql`${table.firstId} < ${table.secondId}`),
    check('duplicate_exceptions_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('duplicate_exceptions_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/**
 * Même personne dans deux arbres d'un même propriétaire, ou deux personnes qu'il sait différentes. Chaque lien est écrit deux
 * fois, une par arbre : aucun arbre ne se lit sans son identifiant, et supprimer l'un des deux efface les deux lignes.
 * `individuals` n'est pas visé, et une fusion ne change rien ici : server/trees/person-links.ts retrouve la fiche qui reste.
 */
export const personLinks = sqliteTable(
  'person_links',
  {
    treeId: treeId(),
    personId: integer('person_id').notNull(),
    otherTreeId: integer('other_tree_id').notNull().references(() => trees.id, { onDelete: 'cascade' }),
    otherId: integer('other_id').notNull(),
    state: text({ enum: LINK_STATES }).notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.personId, table.otherTreeId, table.otherId] }),
    index('person_links_other').on(table.otherTreeId),
    check('person_links_trees', sql`${table.treeId} <> ${table.otherTreeId}`),
    check('person_links_state', sql`${table.state} in ('same', 'different')`),
    check('person_links_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('person_links_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/** Seuils de ces contrôles, pour un arbre où ils ont été changés. */
export const checkLimits = sqliteTable(
  'check_limits',
  {
    treeId: integer('tree_id').primaryKey().references(() => trees.id, { onDelete: 'cascade' }),
    limits: text({ mode: 'json' }).$type<Limits>().notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    check('check_limits_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('check_limits_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/** Rangs qu'un changement a retirés et ajoutés, dans une table où une personne fait partie de la clé. */
export interface RowSwap<Row> { removed: Row[]; added: Row[] }
/**
 * Ce que la fusion de deux fiches a changé hors des fiches : tout ce qui citait `from` cite `to`. Une annulation remet chaque
 * valeur, sauf si l'utilisateur l'a changée depuis. Privé : le journal et les énigmes n'en sortent pas avec l'historique.
 */
export interface MergedRefs {
  from: number
  to: number
  readings: { id: number; before: number[]; after: number[] }[]
  cases: { id: number; people: { before: number[]; after: number[] } | null; hypotheses: { id: number; before: number; after: number }[] }[]
  proposals: { id: number; before: Proposal; after: Proposal }[]
  /** Propositions qui avaient ajouté cette personne. */
  made: { id: number; before: number; after: number }[]
  checks: RowSwap<typeof checkExceptions.$inferSelect>
  distinct: RowSwap<typeof duplicateExceptions.$inferSelect>
  /** Informations ignorées de la fiche qui disparaît, passées à celle qui reste. */
  marks: RowSwap<typeof exemptions.$inferSelect>
  /** Branches partagées à partir de cette personne. Absent des fusions d'avant ce partage. */
  shares?: { userId: string; before: number; after: number }[]
}

/** Copie de fiches venues d'un autre arbre. Le nom de cet arbre est privé : seul le propriétaire le lit. */
export interface CopiedPeople {
  from: { treeId: number; name: string }
  counts: CopyCounts
  /** Personne d'où partait la copie, dans cet arbre. */
  startId: number | null
  /** De chaque source, image, note ou dépôt de départ vers sa copie : la prochaine copie les reprend. */
  docs: [number, number][]
  /** Liens « même personne » posés avec des fiches qui étaient déjà là. Ils suivent l'annulation. */
  links: [one: { treeId: number; id: number }, other: { treeId: number; id: number }][]
  /** Ce changement retire la copie au lieu de la faire. */
  isRemoved?: true
}

/** Historique : un changement fait dans l'application. L'import n'en est pas un, il est dans `imports`. */
export const changes = sqliteTable(
  'changes',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    /** Proche qui l'avait proposé. L'auteur est la personne qui l'a validé. */
    proposedBy: text('proposed_by').references(() => users.id),
    /** Import en place au moment du changement. Après un réimport, il ne s'annule plus. */
    importId: integer('import_id').notNull(),
    /** Changement que celui-ci annule. */
    undoes: integer(),
    /** Pour une fusion, ou son annulation. */
    merged: text({ mode: 'json' }).$type<MergedRefs>(),
    /** Pour une copie depuis un autre arbre, ou son annulation. */
    copied: text({ mode: 'json' }).$type<CopiedPeople>(),
    authorId: text('author_id').notNull().references(() => users.id),
    origin: text({ enum: ['import', 'manual', 'claude'] }).notNull(),
    status: text({ enum: ['official', 'draft'] }).notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    unique('changes_tree_id').on(table.treeId, table.id),
    check('changes_origin', sql`${table.origin} in ('import', 'manual', 'claude')`),
    check('changes_status', sql`${table.status} in ('official', 'draft')`),
  ],
)

/** Rang, origine et informations ignorées d'un enregistrement supprimé. */
export interface KeptRecord {
  position: number
  authorId: string
  origin: 'import' | 'manual' | 'claude'
  status: 'official' | 'draft'
  createdAt: number
  marks: { field: MissingField; authorId: string; origin: 'import' | 'manual' | 'claude'; status: 'official' | 'draft'; createdAt: number }[]
}

/** Enregistrements touchés par un changement, avant et après. Sans lien vers `records` : l'historique survit à un réimport. */
export const changeRecords = sqliteTable(
  'change_records',
  {
    treeId: treeId(),
    changeId: integer('change_id').notNull(),
    recordId: integer('record_id').notNull(),
    /** null si l'enregistrement n'existait pas avant. */
    before: text({ mode: 'json' }).$type<GedcomStructure>(),
    /** null s'il n'existe plus après. */
    after: text({ mode: 'json' }).$type<GedcomStructure>(),
    /** Pour un enregistrement supprimé : ce qu'il faut pour le remettre à sa place, et qui n'est pas dans sa structure. */
    kept: text({ mode: 'json' }).$type<KeptRecord>(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.changeId, table.recordId] }),
    index('change_records_record').on(table.treeId, table.recordId),
    foreignKey({ columns: [table.treeId, table.changeId], foreignColumns: [changes.treeId, changes.id] }).onDelete('cascade'),
  ],
)

export const mediaFiles = sqliteTable(
  'media_files',
  {
    treeId: treeId(),
    recordId: integer('record_id').notNull(),
    position: integer().notNull(),
    /** Valeur FILE du GEDCOM, telle quelle. */
    path: text().notNull(),
    state: text({ enum: ['stored', 'missing', 'external'] }).notNull(),
    /** Nom dans le dossier de l'import, ou dans celui des photos pour une photo ajoutée : core/photos.ts, `isPhotoName`. */
    storedName: text('stored_name'),
    /** Inconnue pour une photo ajoutée. */
    size: integer(),
  },
  (table) => [
    primaryKey({ columns: [table.treeId, table.recordId, table.position] }),
    foreignKey({ columns: [table.treeId, table.recordId], foreignColumns: [records.treeId, records.id] }).onDelete('cascade'),
  ],
)

/** Lignes du fichier que la norme ne permet pas de lire, conservées telles quelles. */
export const unreadableLines = sqliteTable(
  'unreadable_lines',
  { treeId: treeId(), line: integer().notNull(), text: text().notNull() },
  (table) => [primaryKey({ columns: [table.treeId, table.line] })],
)

/**
 * Ce que le dernier fichier importé dit d'une fiche, quand l'arbre dit autre chose : le réimport suivant compare les trois
 * versions. Sans ligne, le fichier disait ce que la fiche contenait avant sa première modification.
 */
export const importBases = sqliteTable(
  'import_bases',
  {
    treeId: treeId(),
    /** Sans lien vers `records` : l'utilisateur a pu refuser ou supprimer la fiche. Son numéro ne sert alors à aucune autre. */
    recordId: integer('record_id').notNull(),
    /** null si le fichier n'a pas cette fiche. */
    structure: text({ mode: 'json' }).$type<GedcomStructure>(),
  },
  (table) => [primaryKey({ columns: [table.treeId, table.recordId] })],
)

/** État d'un arbre juste avant son dernier réimport, pour y revenir. Un seul par arbre. */
export const treeSnapshots = sqliteTable('tree_snapshots', {
  treeId: integer('tree_id').primaryKey().references(() => trees.id, { onDelete: 'cascade' }),
  /** Import qui était en place. */
  importId: integer('import_id').notNull(),
  /** Contenu compressé : trees/snapshots.ts. */
  content: blob({ mode: 'buffer' }).notNull(),
  /** Photos ajoutées que cet état cite : leurs fichiers restent. */
  photos: text({ mode: 'json' }).$type<string[]>().notNull(),
  createdAt: integer('created_at').notNull(),
})

/** Séance de recherche de Claude : ses propositions, et un résumé de ce qui a été cherché. Rien de cela n'est dans l'arbre. */
export const proposalSessions = sqliteTable(
  'proposal_sessions',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    /** Claude ne lit et ne touche que les siennes, un proche aussi. */
    origin: text({ enum: PROPOSAL_ORIGINS }).notNull().default('claude'),
    title: text().notNull(),
    summary: text().notNull().default(''),
    /** Nom de la connexion qui l'a ouverte, vide pour un proche. Recopié : la connexion peut être coupée depuis. */
    linkName: text('link_name').notNull(),
    /** Cette connexion voyait les personnes vivantes : une autre qui ne les voit pas ne lit pas cette séance. */
    seesLiving: integer('sees_living', { mode: 'boolean' }).notNull(),
    authorId: text('author_id').notNull().references(() => users.id),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    unique('proposal_sessions_tree_id').on(table.treeId, table.id),
    check('proposal_sessions_origin', sql`${table.origin} in ('claude', 'contributor')`),
  ],
)

/** Une proposition de Claude. Elle n'entre dans les fiches qu'une fois validée par l'utilisateur, dans l'application. */
export const proposals = sqliteTable(
  'proposals',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    treeId: treeId(),
    sessionId: integer('session_id').notNull(),
    content: text({ mode: 'json' }).$type<Proposal>().notNull(),
    title: text().notNull(),
    /** Empreinte de ce que l'arbre disait de l'information en jeu quand elle a été faite. */
    print: text().notNull(),
    state: text({ enum: PROPOSAL_STATES }).notNull(),
    /** Motif du refus, que Claude ou le proche peut relire. */
    refusal: text().notNull().default(''),
    /** Changement qui l'a fait entrer dans l'arbre. Il reste après une annulation, qui peut elle-même s'annuler. */
    changeId: integer('change_id'),
    /** Personne ou acte qu'elle a ajouté : d'autres propositions s'appuient dessus. */
    madeId: integer('made_id'),
    isCorrected: integer('is_corrected', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    decidedAt: integer('decided_at'),
    decidedBy: text('decided_by').references(() => users.id),
  },
  (table) => [
    index('proposals_state').on(table.treeId, table.state),
    foreignKey({ columns: [table.treeId, table.sessionId], foreignColumns: [proposalSessions.treeId, proposalSessions.id] }).onDelete('cascade'),
    check('proposals_state_known', sql`${table.state} in ('pending', 'accepted', 'refused', 'withdrawn')`),
  ],
)
