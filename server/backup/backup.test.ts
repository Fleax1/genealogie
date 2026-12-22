import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { fictionalArchive } from '../../tests/support/family.ts'
import { access } from '../../tests/support/google.ts'
import { snapshot, startTestServer, temporaryFolder, type TestServer } from '../../tests/support/server.ts'
import { createEmergencyLink } from '../auth/emergency.ts'
import { createBackup } from './create.ts'
import { generateKeys } from './keys.ts'
import { restoreBackup } from './restore.ts'
import { KEPT_ARCHIVES } from './schedule.ts'
import { BackupService } from './service.ts'

let keys: Awaited<ReturnType<typeof generateKeys>>
let server: TestServer
let folder: string
let target: string
beforeAll(async () => {
  keys = await generateKeys()
})
beforeEach(async () => {
  server = await startTestServer({ access })
  const root = temporaryFolder()
  folder = join(root, 'sauvegardes')
  target = join(root, 'restauration')
})
afterEach(() => {
  server.close()
  rmSync(join(folder, '..'), { recursive: true, force: true })
})

// Sans connexion au serveur : l'arbre est créé par une instance locale sur les mêmes données.
async function fill() {
  server.db.$client.close()
  const local = await startTestServer({ dataDir: server.dataDir })
  const first = await local.createTree('Avec images')
  await local.importFile(first, fictionalArchive(40, 1).archive, 'arbre.gdz')
  const { id } = (await local.compact(first)).people[0]!
  await local.addPhoto(first, id, 'Au moulin')
  const photo = (await local.details(first, id)).about.media.find(({ caption }) => caption !== undefined)!
  expect((await local.choosePortrait(first, id, photo.recordId)).status).toBe(200)
  const second = await local.createTree('Sans fichier')
  local.db.$client.close()
  server = await startTestServer({ dataDir: server.dataDir, access })
  return [first, second] as const
}
const backup = (now?: number) => createBackup(server.dataDir, { folder, publicKey: keys.publicKey }, now)

describe('sauvegarde et restauration', () => {
  it('redonne exactement les mêmes arbres et les mêmes fichiers dans un dossier vide', async () => {
    const ids = await fill()
    const before = ids.map((id) => snapshot(server, id))
    const { path, manifest } = await backup()
    expect(manifest.trees[0]!.individuals).toBeGreaterThan(0)
    expect(manifest.trees[0]!.files).toBeGreaterThan(0)

    expect(await restoreBackup(path, target, keys.privateKey)).toEqual(manifest)
    const restored = await startTestServer({ dataDir: target, access })
    expect(ids.map((id) => snapshot(restored, id))).toEqual(before)
    restored.db.$client.close()
    expect(readdirSync(join(server.dataDir, 'staging'))).toEqual([])
  })

  it('ne laisse rien lire sans la clé', async () => {
    await fill()
    const { path } = await backup()
    const content = readFileSync(path)
    expect(content.subarray(0, 21).toString()).toBe('age-encryption.org/v1')
    expect(content.includes('SQLite format')).toBe(false)
    const other = await generateKeys()
    await expect(restoreBackup(path, target, other.privateKey)).rejects.toThrow(/Cette clé n’ouvre pas/)
    await expect(restoreBackup(path, target, 'n’importe quoi')).rejects.toThrow(/clé privée n’est pas valide/)
    expect(readdirSync(target)).toEqual([])
  })

  it('n’emporte ni session ni lien de secours', async () => {
    createEmergencyLink(server.db, access.publicUrl)
    server.db.$client.prepare(`INSERT INTO sessions VALUES ('s', 'local', 'jeton-visible', 9e15, null, null, 0, 0)`).run()
    const { path } = await backup()
    await restoreBackup(path, target, keys.privateKey)
    const restored = readFileSync(join(target, 'genealogie.sqlite'))
    expect(restored.includes('jeton-visible')).toBe(false)
    expect(restored.includes('emergency:')).toBe(false)
    expect(server.db.$client.prepare('SELECT count(*) AS total FROM sessions').get()).toEqual({ total: 1 })
  })

  it('refuse un dossier qui contient déjà quelque chose, sans y toucher', async () => {
    const { path } = await backup()
    mkdirSync(target)
    writeFileSync(join(target, 'genealogie.sqlite'), 'précieux')
    await expect(restoreBackup(path, target, keys.privateKey)).rejects.toThrow(/pas vide/)
    expect(readFileSync(join(target, 'genealogie.sqlite'), 'utf8')).toBe('précieux')
  })

  it('échoue si une photo ajoutée manque, pas si c’est seulement un portrait', async () => {
    const [id] = await fill()
    const photos = join(server.dataDir, 'trees', String(id), 'photos')
    const portrait = server.db.$client.prepare('SELECT portrait FROM individuals WHERE portrait IS NOT NULL').pluck().get() as string
    const { manifest } = await backup()
    rmSync(join(photos, portrait))
    expect((await backup(Date.now() + 1000)).manifest.trees[0]!.files).toBe(manifest.trees[0]!.files - 1)
    rmSync(join(photos, readdirSync(photos)[0]!))
    await expect(backup(Date.now() + 2000)).rejects.toThrow(/absente/)
  })

  it('refuse une archive coupée, sans rien laisser', async () => {
    await fill()
    const { path, size } = await backup()
    truncateSync(path, size - 100)
    await expect(restoreBackup(path, target, keys.privateKey)).rejects.toThrow(/abîmée/)
    expect(readdirSync(target)).toEqual([])
  })

  it('échoue si une image annoncée manque, et garde les archives d’avant', async () => {
    const [id] = await fill()
    const { path } = await backup(Date.now() - 86_400_000)
    const importFolder = readdirSync(join(server.dataDir, 'trees', String(id))).find((name) => name !== 'photos')
    const media = join(server.dataDir, 'trees', String(id), importFolder!, 'media')
    rmSync(join(media, readdirSync(media)[0]!))
    await expect(backup()).rejects.toThrow(/absente/)
    expect(readdirSync(folder).map((name) => join(folder, name))).toEqual([path])
  })

  it('garde seulement les dernières archives et retire les restes', async () => {
    mkdirSync(folder)
    writeFileSync(join(folder, 'x.partiel'), '')
    writeFileSync(join(folder, 'notes.txt'), '')
    const day = 86_400_000
    const paths = []
    for (const age of [3, 2, 1, 0]) paths.push((await backup(Date.now() - age * day)).path)
    const kept = paths.slice(-KEPT_ARCHIVES)
    expect(readdirSync(folder).map((name) => join(folder, name))).toEqual([...kept, join(folder, 'notes.txt')])
  })

  it('se lance et se restaure en ligne de commande, clé saisie au clavier', async () => {
    const run = promisify(execFile)
    const env = { ...process.env, DATA_DIR: server.dataDir, BACKUP_DIR: folder, BACKUP_PUBLIC_KEY: keys.publicKey }
    const done = await run(process.execPath, ['server/backup/run-backup.ts'], { env })
    expect(done.stdout).toMatch(/Sauvegarde faite : 0 arbre/)
    const restoring = run(process.execPath, ['server/backup/restore-backup.ts', join(folder, readdirSync(folder)[0]!), target], { env })
    restoring.child.stdin!.end(`${keys.privateKey}\n`)
    const { stdout, stderr } = await restoring
    expect(stdout).toMatch(/restaurée et vérifiée/)
    expect(stdout + stderr).not.toContain(keys.privateKey)
    expect(existsSync(join(target, 'genealogie.sqlite'))).toBe(true)
  })
})

describe('surveillance', () => {
  const ask = async (one: TestServer) => {
    const response = await one.app.request('/api/health/backup')
    return [response.status, await response.json()]
  }

  it('passe de « absente » à « faite », puis signale un échec', async () => {
    const now = Date.now()
    let run = () => Promise.resolve()
    const service = new BackupService({ folder, publicKey: keys.publicKey }, () => run())
    expect(service.report(now).status).toBe('late')

    run = async () => void (await backup(now))
    await service.check(now)
    expect(service.report(now)).toMatchObject({ status: 'ok' })
    // Un redémarrage ne refait pas la sauvegarde du jour.
    run = () => Promise.reject(new Error('disque plein'))
    await new BackupService({ folder, publicKey: keys.publicKey }, () => run()).check(now)
    expect(readdirSync(folder)).toHaveLength(1)

    const tomorrow = now + 86_400_000
    await service.check(tomorrow)
    expect(service.report(tomorrow).status).toBe('failed')
    run = async () => void (await backup(tomorrow))
    await service.check(tomorrow + 3_600_000)
    expect(service.report(tomorrow + 3_600_000).status).toBe('ok')
  })

  it('répond sans connexion, avec un code d’erreur tant qu’aucune sauvegarde n’existe', async () => {
    const one = await startTestServer({ access, backup: { folder, publicKey: keys.publicKey } })
    expect(await ask(one)).toEqual([503, { status: 'late', lastBackupAt: null }])
    await backup()
    expect(await ask(one)).toEqual([200, { status: 'ok', lastBackupAt: expect.any(Number) }])
    one.close()
    expect((await ask(server))[0]).toBe(404)
  })
})
