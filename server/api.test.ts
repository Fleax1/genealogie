import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { family, fictionalArchive, file, person, tinyPng, witnesses } from '../tests/support/family.ts'
import type { GlobalSearchResults } from '../core/tree/trees.ts'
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

describe('fiches', () => {
  it('envoie une version légère de l’arbre', async () => {
    const id = await server.createTree()
    expect((await server.call('GET', `/trees/${id}/compact`)).body).toBeNull()
    await server.importFile(id, file(
      ...family, '1 MARR', '2 DATE ABT 1800', ...person('I4', 'Zoé /Modèle/'), '1 SEX F', '1 NAME Zoé /Témoin/', '1 DEAT', '2 DATE 1850', '1 FAMC @F1@', '2 PEDI ADOPTED',
    ))
    const { people, families, importedAt } = await server.compact(id)
    expect(importedAt).toBe((await server.tree(id)).import!.importedAt)
    const [pierre, anne, jean, zoe] = people
    expect(jean).toEqual({ id: expect.any(Number), given: 'Jean', surname: 'Témoin', life: '° 1802', birth: { date: '12 MAR 1802' } })
    expect(zoe).toMatchObject({ sex: 'F', life: '† 1850', otherNames: ['Zoé Témoin'] })
    expect(families).toEqual([{
      id: expect.any(Number), partners: [pierre!.id, anne!.id], children: [jean!.id, zoe!.id], pedigrees: { [zoe!.id]: 'ADOPTED' }, married: 'vers 1800', marriage: { date: 'ABT 1800' },
    }])
  })

  it('donne les détails d’une personne, avec ses témoins dans les deux sens', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...witnesses))
    const [jean, rose, pierre, anne] = await Promise.all(['jean', 'rose', 'pierre', 'anne'].map(async (name) => (await server.people(id, name))[0]!.id))
    expect((await server.details(id, jean!)).events).toMatchObject([{ label: 'Naissance', date: '12 MAR 1802', associates: [{ personId: rose, role: 'Marraine' }] }])
    expect((await server.details(id, jean!)).appearances).toEqual([{ personIds: [rose], role: 'Ami ou amie' }, { personIds: [rose], role: 'Voisin ou voisine' }])
    expect((await server.details(id, rose!)).appearances).toEqual([
      { personIds: [jean], role: 'Marraine', event: 'Naissance', date: '12 MAR 1802' },
      { personIds: [pierre, anne], role: 'Témoin', event: 'Mariage', date: '1800' },
    ])
    expect((await server.details(id, anne!)).events.map(({ label }) => label)).toEqual(['Naissance', 'Mariage'])
  })

  it('refuse une personne d’un autre arbre ou un numéro invalide', async () => {
    const [a, b] = [await server.createTree(), await server.createTree()]
    await server.importFile(a, file(...family))
    await server.importFile(b, file(...family))
    const [stranger] = await server.people(b)
    for (const personId of [stranger!.id, 0, 'x', '1e3']) {
      expect((await server.call('GET', `/trees/${a}/people/${personId}`)).status).toBe(404)
    }
  })
})

describe('images', () => {
  const media = (treeId: number, recordId: number, position: number, headers = {}) =>
    server.app.request(`/api/trees/${treeId}/media/${recordId}/${position}`, { headers })

  it('sert l’image d’une fiche, sans jamais exécuter un autre type de fichier', async () => {
    const id = await server.createTree()
    await server.importFile(id, buildZip([
      { name: 'gedcom.ged', content: file(...person('I1', 'Jean /Témoin/'), '1 OBJE @O1@', '0 @O1@ OBJE', '1 FILE actes/né.png', '1 FILE page.html', '1 FILE absente.jpg', '1 FILE https://exemple.test/a.jpg') },
      { name: 'actes/né.png', content: tinyPng },
      { name: 'page.html', content: '<script>alert(1)</script>' },
    ]))
    const [jean] = await server.people(id)
    const { about } = await server.details(id, jean!.id)
    expect(about.media.map(({ state, kind }) => [state, kind])).toEqual([['stored', 'image'], ['stored', 'other'], ['missing', 'image'], ['external', 'image']])
    const { recordId } = about.media[0]!

    const image = await media(id, recordId, 0)
    expect(Buffer.from(await image.arrayBuffer())).toEqual(tinyPng)
    expect(Object.fromEntries(image.headers)).toMatchObject({
      'content-type': 'image/png', 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff',
      'content-disposition': `inline; filename*=UTF-8''n%C3%A9.png`,
    })
    expect((await media(id, recordId, 0, { 'if-none-match': image.headers.get('etag')! })).status).toBe(304)
    const page = await media(id, recordId, 1)
    expect(page.headers.get('content-type')).toBe('application/octet-stream')
    expect(page.headers.get('content-disposition')).toMatch(/^attachment/)
    for (const position of [2, 3, 4]) expect((await media(id, recordId, position)).status).toBe(404)

    const other = await server.createTree()
    expect((await media(other, recordId, 0)).status).toBe(404)
  })

  it('rattache chaque image d’un GDZ à la bonne fiche', async () => {
    const id = await server.createTree()
    await server.importFile(id, fictionalArchive(300, 4).archive)
    let checked = 0
    for (const { id: personId } of (await server.compact(id)).people.slice(0, 40)) {
      const { events } = await server.details(id, personId)
      for (const { title, media: files } of events.flatMap(({ citations }) => citations)) {
        const number = /\d+/.exec(title)![0]
        expect(files).toHaveLength(1)
        const response = await media(id, files[0]!.recordId, files[0]!.position)
        expect(await response.text()).toBe(`image de actes/registre-${number}.jpg, arbre 4`)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(10)
  })
})

describe('recherche dans tous les arbres', () => {
  it('suit les imports et les suppressions', async () => {
    const [a, b] = [await server.createTree('A'), await server.createTree('B')]
    const find = async (query: string) => (await server.call('GET', `/search?q=${encodeURIComponent(query)}`)).body as GlobalSearchResults
    await server.importFile(a, file(...family))
    expect(await find('temoin')).toMatchObject({ total: 2, results: [{ treeId: a }, { treeId: a }] })
    await server.importFile(b, file(...person('I1', 'Jean /Temoing/', '1700'), ...person('I2', 'Zoé /Témoin/')))
    const { results } = await find('temoin')
    expect(results.map(({ treeId, name, isClose }) => [treeId, name, isClose])).toEqual([
      [a, 'Jean Témoin', false], [a, 'Pierre Témoin', false], [b, 'Zoé Témoin', false], [b, 'Jean Temoing', false],
    ])
    await server.importFile(a, file(...person('I1', 'Rose /Modèle/')))
    await server.confirm(a)
    expect((await find('temoin')).total).toBe(2)
    await server.call('DELETE', `/trees/${b}`)
    expect(await find('temoin')).toEqual({ results: [], total: 0 })
  })
})

describe('droits', () => {
  it('l’arbre d’un autre propriétaire n’existe pas, sur toutes les routes', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const [jean] = await server.people(id, 'jean')
    server.db.$client.exec(`INSERT INTO users (id, name, created_at) VALUES ('autre', 'Autre', 0); UPDATE trees SET owner_id = 'autre'`)
    const before = dumpTree(server.db, id)
    const routes = server.app.routes.filter(({ path }) => path.includes(':treeId'))
    const targets = new Set(routes.filter(({ method, path }) => method !== 'ALL' && !path.endsWith('*')).map(({ method, path }) => `${method} ${path}`))
    expect(targets.size).toBeGreaterThanOrEqual(10)
    for (const target of targets) {
      const [method = '', path = ''] = target.split(' ')
      const response = await server.app.request(path.replace(':treeId', String(id)).replace(':personId', String(jean!.id)).replace(':recordId', '1').replace(':position', '0'), { method, ...(method !== 'GET' && { body: '{}' }) })
      expect(response.status, target).toBe(404)
    }
    expect((await server.call('GET', '/trees')).body).toEqual([])
    expect((await server.call('GET', '/search?q=jean')).body).toEqual({ results: [], total: 0 })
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

describe('informations manquantes', () => {
  it('envoie les événements, les lieux et les preuves avec l’arbre', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(
      ...person('I1', 'Jean /Témoin/', 'ABT 1802'), '1 CHR', '2 DATE 3 MAR 1802', '2 PLAC Testigny,  France', '2 SOUR @S1@', '1 DEAT', '1 OCCU fileur', '1 NO MARR',
      ...person('I2', 'Anne /Fictif/'), '1 DEAT Y', '1 BIRT', '2 DATE', '3 PHRASE un soir', '1 OCCU',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 PLAC Testigny, France', '1 NO MARR', '0 @S1@ SOUR', '1 TITL Registre fictif',
    ))
    const { people, families, places, marks } = await server.compact(id)
    expect(people).toMatchObject([
      { life: '° vers 1802', birth: { tag: 'CHR', date: '3 MAR 1802', place: 0, hasProof: true }, job: 'fileur', isNeverMarried: true },
      { birth: { phrase: 'un soir' }, death: {} },
    ])
    // Un événement vide ne dit pas qu'il a eu lieu.
    expect(people[0]).not.toHaveProperty('death')
    expect(people[1]).not.toHaveProperty('job')
    expect(families).toMatchObject([{ marriage: { place: 0 }, isUnmarried: true }])
    expect(places).toEqual(['Testigny, France'])
    expect(marks).toEqual({})
  })

  it('envoie tous les métiers, avec leur date et leur lieu', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(
      ...person('I1', 'Jean /Témoin/'), '1 OCCU fileur', '2 DATE 1820', '2 PLAC Testigny', '1 OCCU', '1 OCCU maire',
      ...person('I2', 'Anne /Fictif/'), '1 OCCU fileuse',
    ))
    const { people, places } = await server.compact(id)
    expect(people[0]).toMatchObject({ job: 'fileur', jobs: [{ text: 'fileur', date: '1820', place: 0 }, { text: 'maire' }] })
    // Rien n'est répété quand un seul mot dit tout.
    expect(people[1]).toMatchObject({ job: 'fileuse' })
    expect(people[1]).not.toHaveProperty('jobs')
    expect(places).toEqual(['Testigny'])
  })

  it('envoie les actes où une personne est en vie, avec leur lieu pour la carte, sans compter un métier', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(
      ...witnesses, '0 @I5@ INDI', '1 NAME Luc /Fictif/', '1 RESI', '2 DATE 1831', '2 PLAC Ailleurs', '1 CENS', '2 PLAC Testigny', '1 OCCU maçon', '2 DATE 1840',
    ))
    const { people, families, places } = await server.compact(id)
    const [, , jean, rose, luc] = people
    expect(rose!.signs).toEqual([{ tag: 'BIRT', date: '12 MAR 1802', role: 'GODP', of: jean!.id }, { tag: 'MARR', date: '1800', role: 'WITN', of: families[0]!.id }])
    expect(luc!.signs).toEqual([{ tag: 'RESI', date: '1831', place: 0 }])
    expect(jean!.signs).toBeUndefined()
    // Le recensement sans date n'apporte rien : son lieu reste dehors.
    expect(places).toEqual(['Ailleurs'])
  })

  it('marque et démarque une information, dans son arbre seulement', async () => {
    const [a, b] = [await server.createTree(), await server.createTree()]
    for (const id of [a, b]) await server.importFile(id, file(...family))
    const [one] = await server.people(a, 'jean')
    expect((await server.mark(a, one!.id, 'job')).status).toBe(204)
    expect((await server.mark(a, one!.id, 'job')).status).toBe(204)
    expect((await server.compact(a)).marks).toEqual({ [one!.id]: ['job'] })
    expect(server.db.$client.prepare('SELECT author_id, origin, status FROM exemptions').all()).toEqual([{ author_id: 'local', origin: 'manual', status: 'official' }])
    expect((await server.mark(b, one!.id, 'job')).status).toBe(404)
    expect((await server.mark(a, one!.id, 'inventé')).status).toBe(400)
    expect((await server.mark(a, one!.id, 'job', false)).status).toBe(204)
    expect((await server.compact(a)).marks).toEqual({})
  })

  it('marque plusieurs personnes d’un coup, toutes ou aucune', async () => {
    const [a, b] = [await server.createTree(), await server.createTree()]
    for (const id of [a, b]) await server.importFile(id, file(...family))
    const ids = (await server.compact(a)).people.map(({ id }) => id)
    expect((await server.markMany(a, { field: 'birth', isMarked: true, personIds: [...ids, ids[0]] })).status).toBe(204)
    expect((await server.compact(a)).marks).toEqual(Object.fromEntries(ids.map((id) => [id, ['birth']])))
    expect((await server.markMany(a, { field: 'birth', isMarked: false, personIds: ids.slice(1) })).status).toBe(204)
    expect((await server.compact(a)).marks).toEqual({ [ids[0]!]: ['birth'] })

    expect((await server.markMany(a, { field: 'job', isMarked: true, personIds: [ids[0], 999_999_999] })).status).toBe(404)
    expect((await server.markMany(b, { field: 'job', isMarked: true, personIds: ids })).status).toBe(404)
    for (const body of [
      {}, { field: 'job', isMarked: true, personIds: [] }, { field: 'job', isMarked: true, personIds: ['1'] }, { field: 'job', personIds: ids }, { field: 'inventé', isMarked: true, personIds: ids },
    ]) expect((await server.markMany(a, body)).status).toBe(400)
    expect((await server.compact(a)).marks).toEqual({ [ids[0]!]: ['birth'] })
    expect((await server.compact(b)).marks).toEqual({})
  })
})
