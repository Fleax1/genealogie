import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { family, fictionalArchive, file } from '../tests/support/family.ts'
import { dumpTree, startTestServer, type TestServer } from '../tests/support/server.ts'
import { buildZip } from '../tests/support/zip.ts'

let server: TestServer
beforeEach(async () => {
  server = await startTestServer()
})
afterEach(() => server.close())

describe('arbres', () => {
  it('se créent, se modifient et se suppriment', async () => {
    const created = await server.call('POST', '/trees', { name: '  Branche   Témoin ', color: 'violet' })
    expect(created).toMatchObject({ status: 201, body: { name: 'Branche Témoin', color: 'violet', status: 'active', import: null, root: null, job: null } })
    const { id } = created.body
    const changed = await server.call('PATCH', `/trees/${id}`, { name: 'Autre nom', color: 'blue', status: 'paused' })
    expect(changed.body).toMatchObject({ name: 'Autre nom', color: 'blue', status: 'paused' })
    expect((await server.call('DELETE', `/trees/${id}`)).status).toBe(204)
    expect((await server.call('GET', '/trees')).body).toEqual([])
  })

  it.each([{}, { name: ' ', color: 'teal' }, { name: 'a'.repeat(81), color: 'teal' }, { name: 'a', color: 'fluo' }, { name: 'a', color: 'teal', status: 'x' }])(
    'refusent une création invalide : %j',
    async (body) => {
      expect((await server.call('POST', '/trees', body)).status).toBe(400)
      expect((await server.call('GET', '/trees')).body).toEqual([])
    },
  )

  it('un numéro supprimé ne resert jamais', async () => {
    const first = await server.createTree()
    await server.call('DELETE', `/trees/${first}`)
    expect(await server.createTree()).toBeGreaterThan(first)
  })

  it('refusent une racine d’un autre arbre', async () => {
    const [a, b] = [await server.createTree(), await server.createTree()]
    await server.importFile(a, file(...family))
    await server.importFile(b, file(...family))
    const [stranger] = await server.people(b)
    expect((await server.call('PATCH', `/trees/${a}`, { rootId: stranger!.id })).status).toBe(400)
    expect((await server.tree(a)).root).toBeNull()
  })
})

describe('import', () => {
  it('range l’arbre, ses images et son rapport', async () => {
    const id = await server.createTree()
    const { archive, expected } = fictionalArchive(400, 1)
    expect(await server.importFile(id, archive, 'Fictif.gdz')).toBeNull()

    expect((await server.tree(id)).import).toMatchObject({
      fileName: 'Fictif.gdz', individuals: expected.individuals, families: expected.families,
      sources: expected.sources, media: expected.media,
    })
    expect(await server.report(id)).toMatchObject({ format: 'GDZ', individuals: expected.individuals, lines: { total: expected.lines }, reimport: null })

    const [folder] = readdirSync(join(server.dataDir, 'trees', String(id)))
    const root = join(server.dataDir, 'trees', String(id), folder!)
    expect(readFileSync(join(root, 'source'))).toEqual(archive)
    const stored = server.db.$client.prepare('SELECT path, state, stored_name FROM media_files').all() as { path: string; state: string; stored_name: string }[]
    expect(stored).toHaveLength(expected.media)
    for (const media of stored) {
      expect(media.state).toBe('stored')
      expect(readFileSync(join(root, 'media', media.stored_name), 'utf8')).toBe(`image de ${media.path}, arbre 1`)
    }
    expect(readdirSync(join(server.dataDir, 'staging'))).toEqual([])
  })

  it('conserve les tags inconnus et les lignes illisibles', async () => {
    const id = await server.createTree()
    await server.importFile(id, file('0 @I1@ INDI', '1 _CERT oui', '2 DATE 1802', 'une ligne illisible', '0 @L1@ _LOC', '1 NAME lieu'))
    const rows = server.db.$client.prepare(`SELECT kind, structure FROM records WHERE kind != 'HEAD'`).all() as { kind: string; structure: string }[]
    expect(rows.map(({ kind }) => kind)).toEqual(['INDI', '_LOC'])
    expect(JSON.parse(rows[0]!.structure).children).toMatchObject([{ tag: '_CERT', payload: 'oui', children: [{ tag: 'DATE', payload: '1802' }] }])
    expect(server.db.$client.prepare('SELECT text FROM unreadable_lines').all()).toEqual([{ text: 'une ligne illisible' }])
    expect((await server.report(id)).unknownTags.map(({ path }) => path).sort()).toEqual(['INDI._CERT', '_LOC'])
  })

  it('enregistre l’auteur, l’origine et le statut', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    expect(server.db.$client.prepare('SELECT DISTINCT author_id, origin, status FROM records').all()).toEqual([
      { author_id: 'local', origin: 'import', status: 'official' },
    ])
  })

  it('signale une image absente ou hébergée ailleurs sans refuser le fichier', async () => {
    const id = await server.createTree()
    await server.importFile(id, buildZip([{ name: 'gedcom.ged', content: file('0 @O1@ OBJE', '1 FILE absente.jpg', '1 FILE https://exemple.test/a.jpg') }]))
    expect(server.db.$client.prepare('SELECT state FROM media_files ORDER BY position').all()).toEqual([{ state: 'missing' }, { state: 'external' }])
    expect((await server.report(id)).media).toMatchObject({ missing: 1, external: 1 })
  })

  it('accepte une filiation en boucle', async () => {
    const id = await server.createTree()
    const loop = ['0 @I1@ INDI', '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I1@']
    expect(await server.importFile(id, file(...loop))).toBeNull()
    expect((await server.report(id)).loops.count).toBe(1)
  })

  it('propose les personnes pour choisir la racine, sans tenir compte des accents', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    expect(await server.people(id)).toHaveLength(3)
    const [jean] = await server.people(id, 'temoin JEAN')
    expect(jean).toMatchObject({ name: 'Jean Témoin', life: '° 1802' })
    expect(await server.people(id, '%')).toHaveLength(3)
    const { body } = await server.call('PATCH', `/trees/${id}`, { rootId: jean!.id })
    expect(body.root).toEqual(jean)
  })

  it('refuse un second fichier pendant un import', async () => {
    const id = await server.createTree()
    await server.upload(id, fictionalArchive(3000, 1).archive)
    expect((await server.upload(id, file(...family))).status).toBe(409)
    await server.settle(id)
    expect((await server.tree(id)).import?.individuals).toBe(3000)
  })
})

describe('droits', () => {
  it('l’arbre d’un autre propriétaire n’existe pas, sur toutes les routes', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    server.db.$client.exec(`INSERT INTO users VALUES ('autre', 'Autre', 0); UPDATE trees SET owner_id = 'autre'`)
    const before = dumpTree(server.db, id)
    const routes = server.app.routes.filter(({ path }) => path.includes(':treeId'))
    const targets = new Set(routes.filter(({ method, path }) => method !== 'ALL' && !path.endsWith('*')).map(({ method, path }) => `${method} ${path}`))
    expect(targets.size).toBeGreaterThanOrEqual(8)
    for (const target of targets) {
      const [method = '', path = ''] = target.split(' ')
      const response = await server.app.request(path.replace(':treeId', String(id)), { method, ...(method !== 'GET' && { body: '{}' }) })
      expect(response.status, target).toBe(404)
    }
    expect((await server.call('GET', '/trees')).body).toEqual([])
    expect(dumpTree(server.db, id)).toEqual(before)
  })

  it('une page d’un autre site ne peut rien modifier', async () => {
    const id = await server.createTree()
    const evil = { origin: 'https://autre-site.test', host: 'localhost:3000' }
    expect((await server.call('DELETE', `/trees/${id}`, undefined, evil)).status).toBe(403)
    expect((await server.call('POST', '/trees', { name: 'x', color: 'teal' }, { origin: 'null' })).status).toBe(403)
    const own = { origin: 'http://localhost:3000', host: 'localhost:3000' }
    expect((await server.call('PATCH', `/trees/${id}`, { name: 'Bon' }, own)).status).toBe(200)
  })
})
