import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from 'drizzle-kit/api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LIMITS } from '../../core/research/checks.ts'
import { blankReading } from '../../core/research/journal.ts'
import { eventInput, addEvent, proposal } from '../../tests/support/proposals.ts'
import { family, fictionalArchive, file, located, proofs, witnesses } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { dumpTree, startTestServer, temporaryFolder } from '../../tests/support/server.ts'
import { hashToken } from '../claude/authorization.ts'
import { findClaudeLink, openTree } from '../trees/access.ts'
import { readProposals } from '../trees/proposals.ts'
import { OWNER_ID } from '../trees/queries.ts'
import { ensureOwners } from '../trees/writer/accounts.ts'
import { acceptProposals, openSession, saveProposal } from '../trees/writer/proposals.ts'
import { inviteGuest } from '../trees/writer/shares.ts'
import { createTree } from '../trees/writer/trees.ts'
import { backupDatabase, connect, KEPT_BACKUPS, openDatabase, whenFree } from './database.ts'
import * as schema from './schema.ts'

let folder: string
beforeEach(() => {
  folder = temporaryFolder()
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const backups = () => (existsSync(join(folder, 'backups')) ? readdirSync(join(folder, 'backups')) : [])

/** Copie des migrations, avec une de plus. */
function withExtraMigration(sql: string): string {
  const migrations = join(folder, 'migrations')
  cpSync(join(import.meta.dirname, 'migrations'), migrations, { recursive: true })
  const journalPath = join(migrations, 'meta/_journal.json')
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'))
  journal.entries.push({ idx: 99, version: '6', when: Date.now() + 1e9, tag: '0099_test', breakpoints: true })
  writeFileSync(journalPath, JSON.stringify(journal))
  writeFileSync(join(migrations, '0099_test.sql'), sql)
  return migrations
}

describe('openDatabase', () => {
  it('crée la base en mode WAL, puis la rouvre sans copie inutile', () => {
    const db = openDatabase(folder)
    expect(db.$client.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1)
    db.$client.close()
    openDatabase(folder).$client.close()
    expect(backups()).toEqual([])
  })

  it('copie la base avant une migration, avec ses données d’avant', () => {
    const db = openDatabase(folder)
    createTree(db, ensureOwners(db), { name: 'Témoin', color: 'teal', status: 'active' })
    db.$client.close()

    const updated = openDatabase(folder, { migrations: withExtraMigration('ALTER TABLE trees ADD COLUMN essai text;') })
    expect(updated.$client.prepare('SELECT name, essai FROM trees').all()).toEqual([{ name: 'Témoin', essai: null }])
    updated.$client.close()

    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    const copy = new Database(join(folder, 'backups', backups()[0]!), { readonly: true })
    expect(copy.prepare('SELECT * FROM trees').all()).toHaveLength(1)
    expect(copy.prepare('SELECT * FROM trees').get()).not.toHaveProperty('essai')
    copy.close()
  })

  it('refuse de démarrer si une migration échoue, et laisse les données intactes', () => {
    const db = openDatabase(folder)
    createTree(db, ensureOwners(db), { name: 'Témoin', color: 'teal', status: 'active' })
    db.$client.close()
    const migrations = withExtraMigration('DELETE FROM trees;--> statement-breakpoint\nALTER TABLE absente ADD COLUMN essai text;')
    expect(() => openDatabase(folder, { migrations })).toThrow()
    const again = openDatabase(folder)
    expect(again.$client.prepare('SELECT name FROM trees').all()).toEqual([{ name: 'Témoin' }])
    again.$client.close()
  })
})

describe('structure de la base', () => {
  it('les migrations sont à jour avec le schéma', async () => {
    const meta = join(import.meta.dirname, 'migrations/meta')
    const last = readdirSync(meta).filter((name) => name.endsWith('_snapshot.json')).sort().at(-1)!
    const snapshot = JSON.parse(readFileSync(join(meta, last), 'utf8'))
    const current = await generateSQLiteDrizzleJson(schema, snapshot.id)
    expect(await generateSQLiteMigration(snapshot, current)).toEqual([])
  })
})

/** Une base d'avant la copie entre arbres. */
const BEFORE_COPIES = 'ALTER TABLE changes DROP COLUMN copied;'
/** Annule aussi la migration des liens entre arbres. */
const BEFORE_LINKS = `${BEFORE_COPIES} DROP TABLE person_links;`
/** Annule aussi la migration du partage d'une branche. */
const BEFORE_BRANCHES = `${BEFORE_LINKS} ALTER TABLE shares DROP COLUMN branch_kind; ALTER TABLE shares DROP COLUMN branch_person_id;`
/** Annule la migration des doublons. */
const BEFORE_DUPLICATES = `${BEFORE_BRANCHES} DROP TABLE duplicate_exceptions; ALTER TABLE changes DROP COLUMN merged;`
/** Annule aussi celle des contrôles de cohérence. */
const BEFORE_CHECKS = `${BEFORE_DUPLICATES} DROP TABLE check_exceptions; DROP TABLE check_limits;`
/** Annule aussi celle des dossiers d'énigme. */
const BEFORE_CASES = `${BEFORE_CHECKS} DROP TABLE cases;`
/** Annule aussi celle du journal de recherche. */
const BEFORE_JOURNAL = `${BEFORE_CASES} DROP TABLE readings;`
/** Annule aussi celle des proches qui contribuent : deux tables retrouvent leur forme d'avant. */
const BEFORE_CONTRIBUTORS = `${BEFORE_JOURNAL} PRAGMA foreign_keys = OFF; ALTER TABLE changes DROP COLUMN proposed_by;
  CREATE TABLE old_shares (tree_id integer NOT NULL REFERENCES trees(id) ON DELETE cascade, user_id text NOT NULL REFERENCES users(id) ON DELETE cascade, role text NOT NULL, sees_living integer NOT NULL,
    expires_at integer NOT NULL, created_at integer NOT NULL, can_download integer DEFAULT false NOT NULL, PRIMARY KEY (tree_id, user_id), CONSTRAINT shares_role CHECK (role in ('reader', 'editor')));
  INSERT INTO old_shares SELECT tree_id, user_id, role, sees_living, expires_at, created_at, can_download FROM shares;
  DROP TABLE shares; ALTER TABLE old_shares RENAME TO shares; CREATE INDEX shares_user ON shares (user_id);
  CREATE TABLE old_sessions (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, tree_id integer NOT NULL REFERENCES trees(id) ON DELETE cascade, title text NOT NULL, summary text DEFAULT '' NOT NULL, link_name text NOT NULL,
    sees_living integer NOT NULL, author_id text NOT NULL REFERENCES users(id), created_at integer NOT NULL);
  INSERT INTO old_sessions SELECT id, tree_id, title, summary, link_name, sees_living, author_id, created_at FROM proposal_sessions;
  DROP TABLE proposal_sessions; ALTER TABLE old_sessions RENAME TO proposal_sessions; CREATE UNIQUE INDEX proposal_sessions_tree_id ON proposal_sessions (tree_id, id); PRAGMA foreign_keys = ON;`
/** Annule aussi celle des téléchargements. */
const BEFORE_DOWNLOADS = `${BEFORE_CONTRIBUTORS} DROP TABLE downloads; ALTER TABLE shares DROP COLUMN can_download;`
/** Annule aussi celle des jetons de claude.ai. */
const BEFORE_CLAUDE_AI = `${BEFORE_DOWNLOADS} DROP TABLE claude_grants;`
/** Annule aussi celle des propositions de Claude. */
const BEFORE_PROPOSALS = `${BEFORE_CLAUDE_AI} DROP TABLE proposals; DROP TABLE proposal_sessions;`
/** Annule aussi celle de ses connexions. */
const BEFORE_CLAUDE = `${BEFORE_PROPOSALS} DROP TABLE claude_token_trees; DROP TABLE claude_tokens;`
/** Annule aussi celle de la comparaison des imports. */
const BEFORE_COMPARISON = `${BEFORE_CLAUDE} DROP TABLE import_bases; DROP TABLE tree_snapshots;`
/** Annule aussi celle de la carte. */
const BEFORE_MAP = `${BEFORE_COMPARISON} DROP TABLE place_positions; ALTER TABLE events DROP COLUMN latitude; ALTER TABLE events DROP COLUMN longitude;`
/** Annule aussi celle des portraits. */
const BEFORE_PORTRAITS = `${BEFORE_MAP} ALTER TABLE individuals DROP COLUMN portrait; ALTER TABLE individuals DROP COLUMN portrait_of;`
/** Annule la migration de l'historique, et celle des liens, qui complète une de ses tables. */
const BEFORE_HISTORY = `${BEFORE_PORTRAITS} DROP TABLE change_records; DROP TABLE changes;`
/** Annule aussi celle du partage, puis celle du lot 7. */
const BEFORE_SIGN_IN = `${BEFORE_HISTORY} DROP TABLE shares; DROP TABLE settings; DROP TABLE accounts; DROP TABLE sessions; DROP TABLE verifications; DROP INDEX users_email_unique;
  ALTER TABLE users DROP COLUMN email; ALTER TABLE users DROP COLUMN email_verified; ALTER TABLE users DROP COLUMN image;
  ALTER TABLE users DROP COLUMN updated_at;`

describe('migration de la connexion', () => {
  it('garde le propriétaire, ses arbres et leurs auteurs', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    const before = dumpTree(server.db, id)
    // Retour à la base du lot 6.
    server.db.$client.exec(`${BEFORE_SIGN_IN}
      DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 20)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(dumpTree(updated, id)).toEqual(before)
    expect(updated.$client.prepare('SELECT id, name, email FROM users').all()).toEqual([{ id: 'local', name: 'Propriétaire', email: null }])
    updated.$client.close()
  })
})

describe('migration du partage', () => {
  it('garde le compte Google du propriétaire, ses appareils et ses arbres, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder, access })
    const id = createTree(server.db, OWNER_ID, { name: 'A', color: 'teal', status: 'active' })
    await new Browser(server).signIn(ownerProfile)
    vi.unstubAllGlobals()
    const before = dumpTree(server.db, id)
    // Retour à la base en ligne avant le partage.
    server.db.$client.exec(`${BEFORE_HISTORY} DROP TABLE shares; DROP TABLE settings; DROP INDEX accounts_guest; ALTER TABLE accounts DROP COLUMN email;
      CREATE UNIQUE INDEX accounts_user ON accounts (user_id, provider_id); UPDATE sessions SET ip_address = '203.0.113.7';
      DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 19)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    ensureOwners(updated, [ownerProfile.email])
    expect(dumpTree(updated, id)).toEqual(before)
    expect(updated.$client.prepare('SELECT account_id, email FROM accounts').all()).toEqual([{ account_id: 'google-1', email: ownerProfile.email }])
    expect(updated.$client.prepare('SELECT ip_address FROM sessions').all()).toEqual([{ ip_address: null }])
    updated.$client.close()
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
  })
})

describe('migration des associations', () => {
  it('donne la même lecture qu’un nouvel import, sans réimporter', async () => {
    const server = await startTestServer({ dataDir: folder })
    const [a, b] = [await server.createTree('A'), await server.createTree('B')]
    await server.importFile(a, file(...witnesses))
    await server.importFile(b, file(...witnesses))
    const read = (client: Database.Database) => client.prepare('SELECT * FROM associations ORDER BY 1, 2, 3').all()
    const imported = read(server.db.$client)
    expect(imported).toHaveLength(6)
    // Retour à la base du lot 3.
    server.db.$client.exec(`${BEFORE_SIGN_IN} DROP TABLE associations; DROP INDEX records_tree_xref; DROP TABLE exemptions; ALTER TABLE events DROP COLUMN has_proof;
      DELETE FROM __drizzle_migrations WHERE created_at > (SELECT min(created_at) FROM __drizzle_migrations)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(read(updated.$client)).toEqual(imported)
    updated.$client.close()
  })
})

describe('migration des informations manquantes', () => {
  it('donne la même lecture qu’un nouvel import, sans réimporter', async () => {
    const server = await startTestServer({ dataDir: folder })
    const ids = [await server.createTree('A'), await server.createTree('B')]
    for (const id of ids) await server.importFile(id, file(...proofs))
    await server.importFile(await server.createTree('C'), fictionalArchive(300, 4).archive)
    const read = (client: Database.Database) => client.prepare('SELECT * FROM events ORDER BY tree_id, record_id, position').all() as { tag: string; has_proof: number }[]
    const imported = read(server.db.$client)
    expect(imported.filter(({ tag }) => tag === 'NO')).toHaveLength(4)
    expect(new Set(imported.map(({ has_proof }) => has_proof))).toEqual(new Set([0, 1]))
    // Retour à la base du lot 5.
    server.db.$client.exec(`${BEFORE_SIGN_IN} DROP TABLE exemptions; DELETE FROM events WHERE tag = 'NO'; ALTER TABLE events DROP COLUMN has_proof;
      DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 21)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(read(updated.$client)).toEqual(imported)
    updated.$client.close()
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
  })
})

describe('migration de l’historique', () => {
  it('ajoute deux tables vides et ne touche à rien d’autre, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_HISTORY} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 18)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(dumpTree(updated, id)).toEqual(before)
    expect(dumpTree(updated, id)).toMatchObject({ changes: [], change_records: [] })
    updated.$client.close()
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
  })
})

describe('migration des liens de famille', () => {
  it('garde l’historique du lot 13, qui s’annule toujours, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    const jean = (await server.people(id, 'jean'))[0]!.id
    const { body } = await server.edit(id, jean, { kind: 'delete-event', at: 1 })
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_PORTRAITS} ALTER TABLE change_records DROP COLUMN kept;
      DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 17)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(dumpTree(updated.db, id)).toEqual(before)
    expect((await updated.undo(id, body.changeId)).status).toBe(200)
    updated.db.$client.close()
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
  })
})

describe('migration des portraits', () => {
  it('garde l’arbre et son historique, puis accepte des photos, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    const jean = (await server.people(id, 'jean'))[0]!.id
    await server.edit(id, jean, { kind: 'delete-event', at: 1 })
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_PORTRAITS} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 16)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(dumpTree(updated.db, id)).toEqual(before)
    expect((await updated.addPhoto(id, jean, 'Au moulin')).status).toBe(200)
    updated.db.$client.close()
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
  })
})

describe('migration de la carte', () => {
  it('lit les coordonnées des fichiers déjà importés comme un nouvel import, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const [a, b] = [await server.createTree('A'), await server.createTree('B')]
    await server.importFile(a, file(...located))
    await server.importFile(b, file(...witnesses))
    const before = [a, b].map((id) => dumpTree(server.db, id))
    const read = () => server.db.$client.prepare('SELECT latitude, longitude FROM events WHERE latitude IS NOT NULL ORDER BY record_id, position').all()
    expect(read()).toEqual([{ latitude: 49.44, longitude: 1.1 }, { latitude: -20.88, longitude: -55.45 }])
    server.db.$client.exec(`${BEFORE_MAP} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 15)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect([a, b].map((id) => dumpTree(updated, id))).toEqual(before)
    updated.$client.close()
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
  })
})

describe('copies locales', () => {
  it('garde les plus récentes seulement', async () => {
    const db = openDatabase(folder)
    const made: string[] = []
    for (let index = 0; index < KEPT_BACKUPS + 2; index++) {
      made.push(backupDatabase(db, folder, 'reimport'))
      await new Promise((resolve) => setTimeout(resolve, 3))
    }
    db.$client.close()
    expect(backups().map((name) => join(folder, 'backups', name)).sort()).toEqual(made.slice(-KEPT_BACKUPS))
  })
})

describe('whenFree', () => {
  it('attend la fin d’une autre écriture sans bloquer le serveur', async () => {
    const db = openDatabase(folder, { busyTimeout: 1 })
    const owner = ensureOwners(db)
    const other = connect(folder)
    other.$client.exec('BEGIN IMMEDIATE')
    let ticks = 0
    const timer = setInterval(() => ticks++, 10)
    const write = whenFree(() => createTree(db, owner, { name: 'Attente', color: 'teal', status: 'active' }))
    setTimeout(() => other.$client.exec('COMMIT'), 250)
    expect(await write).toBeGreaterThan(0)
    clearInterval(timer)
    expect(ticks).toBeGreaterThan(5)
    other.$client.close()
    db.$client.close()
  })
})

describe('migration des positions approximatives', () => {
  it('garde les lieux déjà placés à la main, sans décider pour eux, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...located))
    await server.locate(id, 'Testigny, France', [10, 20])
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_COMPARISON} ALTER TABLE place_positions DROP COLUMN is_approximate;
      DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 14)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(dumpTree(updated, id)).toEqual(before)
    expect(updated.$client.prepare('SELECT place, latitude, longitude, is_approximate FROM place_positions').all()).toEqual([{ place: 'Testigny, France', latitude: 10, longitude: 20, is_approximate: null }])
    updated.$client.close()
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
  })
})

describe('migration de la comparaison des imports', () => {
  it('garde un arbre déjà modifié, et le compare à son fichier d’origine', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...located))
    const [person] = await server.people(id)
    await server.edit(id, person!.id, { kind: 'delete-event', at: 1 })
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_COMPARISON} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 13)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(dumpTree(updated.db, id)).toEqual(before)
    expect(await updated.importFile(id, file(...located))).toMatchObject({ preview: { edited: 1, points: { conflict: 0, changed: 0 } } })
    updated.db.$client.close()
  })
})

describe('migration des connexions de Claude', () => {
  it('ne touche à aucun arbre et n’ouvre rien à Claude, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_CLAUDE} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 12)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(dumpTree(updated.db, id)).toEqual(before)
    expect((await updated.call('GET', '/claude')).body).toEqual([])
    updated.db.$client.close()
  })
})

describe('migration des propositions de Claude', () => {
  it('garde l’arbre, son historique et les connexions, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    await server.edit(id, (await server.people(id, 'jean'))[0]!.id, { kind: 'delete-event', at: 1 })
    const { links } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId: id }] })).body
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_PROPOSALS} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 11)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(dumpTree(updated.db, id)).toEqual(before)
    expect((await updated.call('GET', '/claude')).body).toEqual(links)
    expect((await updated.call('GET', `/trees/${id}/proposals`)).body).toEqual({ sessions: [], hasMore: false })
    updated.db.$client.close()
  })
})

describe('migration de claude.ai', () => {
  it('garde l’arbre et les connexions, et n’ouvre rien de plus, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    const { token, links } = (await server.call('POST', '/claude', { name: 'Essai', trees: [{ treeId: id }] })).body
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_CLAUDE_AI} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 10)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(dumpTree(updated.db, id)).toEqual(before)
    expect((await updated.call('GET', '/claude')).body).toEqual(links)
    expect(findClaudeLink(updated.db, hashToken(token))).toMatchObject({ id: links[0].id })
    expect(updated.db.$client.prepare('SELECT count(*) AS n FROM claude_grants').get()).toEqual({ n: 0 })
    updated.db.$client.close()
  })
})

describe('migration des téléchargements', () => {
  it('garde l’arbre et les invités, sans leur ouvrir le téléchargement, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    inviteGuest(server.db, openTree(server.db, OWNER_ID, id)!, 'cousine@example.com', { role: 'editor', seesLiving: false, canDownload: false, branch: null })
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_DOWNLOADS} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 9)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(dumpTree(updated, id)).toEqual(before)
    expect(before).toMatchObject({ shares: [{ role: 'editor', sees_living: 0, can_download: 0 }], downloads: [] })
    updated.$client.close()
  })
})

describe('migration des proches qui contribuent', () => {
  it('garde les invités avec leur droit et les propositions de Claude, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    const scope = openTree(server.db, OWNER_ID, id)!
    for (const [rank, role] of (['reader', 'editor'] as const).entries()) inviteGuest(server.db, scope, `cousine-${rank}@example.com`, { role, seesLiving: true, canDownload: rank === 1, branch: null })
    const jean = (await server.people(id, 'jean'))[0]!.id
    const session = openSession(server.db, scope, 'Essai', 'Recherche fictive')
    for (const value of ['Meunier', 'Tisserand']) saveProposal(server.db, scope, session, proposal(addEvent({ id: jean }, eventInput('OCCU', { value }))))
    const [first] = readProposals(server.db, scope).sessions[0]!.proposals
    acceptProposals(server.db, scope, [first!])
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_CONTRIBUTORS} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 8)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(dumpTree(updated, id)).toEqual(before)
    expect(before).toMatchObject({ shares: expect.arrayContaining([expect.objectContaining({ role: 'reader', can_download: 0 }), expect.objectContaining({ role: 'editor', can_download: 1 })]), proposal_sessions: [{ origin: 'claude' }], changes: [{ origin: 'claude', proposed_by: null }] })
    updated.$client.close()
  })
})

describe('migration du journal de recherche', () => {
  it('ajoute un journal vide après une copie, sans toucher aux arbres', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const before = await server.compact(id)
    server.db.$client.exec(`${BEFORE_JOURNAL} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 7)`)
    server.db.$client.close()

    const updated = await startTestServer({ dataDir: folder })
    expect((await updated.call('GET', `/trees/${id}/readings`)).body).toEqual({ readings: [], foundAt: [] })
    expect(await updated.compact(id)).toEqual(before)
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    updated.db.$client.close()
  })
})

describe('migration des dossiers d’énigme', () => {
  it('n’ajoute aucun dossier, après une copie, sans toucher aux arbres ni au journal', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    await server.call('POST', `/trees/${id}/readings`, { ...blankReading('2026-12-01'), kinds: ['birth'], place: 'Testigny' })
    const read = async (one: typeof server) => [await one.compact(id), (await one.call('GET', `/trees/${id}/readings`)).body]
    const before = await read(server)
    server.db.$client.exec(`${BEFORE_CASES} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 6)`)
    server.db.$client.close()

    const updated = await startTestServer({ dataDir: folder })
    expect((await updated.call('GET', `/trees/${id}/cases`)).body).toEqual([])
    expect(await read(updated)).toEqual(before)
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    updated.db.$client.close()
  })
})

describe('migration des contrôles de cohérence', () => {
  it('part des seuils de départ, sans exception, après une copie et sans toucher aux arbres', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const before = await server.compact(id)
    server.db.$client.exec(`${BEFORE_CHECKS} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 5)`)
    server.db.$client.close()

    const updated = await startTestServer({ dataDir: folder })
    expect((await updated.call('GET', `/trees/${id}/checks`)).body).toEqual({ limits: DEFAULT_LIMITS, exceptions: [] })
    expect(await updated.compact(id)).toEqual(before)
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    updated.db.$client.close()
  })
})

describe('migration des doublons', () => {
  it('part sans paire écartée, après une copie, et garde l’historique annulable', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const jean = (await server.people(id, 'jean'))[0]!.id
    const { body } = await server.relate(id, { kind: 'delete', personId: jean })
    const before = [await server.compact(id), await server.history(id)]
    server.db.$client.exec(`${BEFORE_DUPLICATES} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 4)`)
    server.db.$client.close()

    const updated = await startTestServer({ dataDir: folder })
    expect((await updated.call('GET', `/trees/${id}/duplicates`)).body).toEqual({ distinct: [] })
    expect([await updated.compact(id), await updated.history(id)]).toEqual(before)
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect((await updated.undo(id, body.changeId)).status).toBe(200)
    expect((await updated.people(id, 'jean'))[0]!.id).toBe(jean)
    updated.db.$client.close()
  })
})

describe('migration du partage d’une branche', () => {
  it('garde les invités avec l’arbre entier et leurs droits, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree('A')
    await server.importFile(id, file(...witnesses))
    inviteGuest(server.db, openTree(server.db, OWNER_ID, id)!, 'cousine@example.com', { role: 'editor', seesLiving: true, canDownload: true, branch: null })
    const before = dumpTree(server.db, id)
    server.db.$client.exec(`${BEFORE_BRANCHES} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 3)`)
    server.db.$client.close()
    const updated = openDatabase(folder)
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(dumpTree(updated, id)).toEqual(before)
    const { shares: [share] } = before as unknown as { shares: [{ user_id: string }] }
    const { role, seesLiving, canDownload, branch } = openTree(updated, share.user_id, id)!
    expect({ role, seesLiving, canDownload, branch }).toEqual({ role: 'editor', seesLiving: true, canDownload: true, branch: undefined })
    updated.$client.close()
  })
})

describe('migration des liens entre arbres', () => {
  it('part sans aucun lien, après une copie, sans toucher aux arbres', async () => {
    const server = await startTestServer({ dataDir: folder })
    const ids = [await server.createTree('A'), await server.createTree('B')] as const
    for (const id of ids) await server.importFile(id, file(...family))
    const [personId, otherId] = [(await server.people(ids[0]))[0]!.id, (await server.people(ids[1]))[0]!.id]
    const before = ids.map((id) => dumpTree(server.db, id))
    server.db.$client.exec(`${BEFORE_LINKS} DELETE FROM __drizzle_migrations WHERE created_at IN (SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 2)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect(ids.map((id) => dumpTree(updated.db, id))).toEqual(before)
    expect((await updated.call('POST', `/trees/${ids[0]}/links`, { personId, otherTreeId: ids[1], otherId, state: 'same' })).body.same).toHaveLength(1)
    updated.db.$client.close()
  })
})

describe('migration des copies entre arbres', () => {
  it('garde l’historique, qui s’annule toujours, après une copie de la base', async () => {
    const server = await startTestServer({ dataDir: folder })
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const { body } = await server.relate(id, { kind: 'delete', personId: (await server.people(id, 'jean'))[0]!.id })
    const before = [await server.compact(id), await server.history(id)]
    server.db.$client.exec(`${BEFORE_COPIES} DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)`)
    server.db.$client.close()
    const updated = await startTestServer({ dataDir: folder })
    expect(backups()).toEqual([expect.stringMatching(/avant-migration\.sqlite$/)])
    expect([await updated.compact(id), await updated.history(id)]).toEqual(before)
    expect((await updated.undo(id, body.changeId)).status).toBe(200)
    updated.db.$client.close()
  })
})
