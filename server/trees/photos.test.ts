import { existsSync, readdirSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PersonDetails } from '../../core/tree/person-details.ts'
import type { TreeSummary } from '../../core/tree/trees.ts'
import { file, person, tinyJpeg, tinyPng, witnesses } from '../../tests/support/family.ts'
import { access, Browser, ownerProfile } from '../../tests/support/google.ts'
import { livingArchive } from '../../tests/support/living.ts'
import { dumpTree, photoForm, snapshot, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { buildZip } from '../../tests/support/zip.ts'
import { MAX_PHOTO_SIZE } from '../photo-files.ts'
import { tidyTreeFiles } from '../files.ts'
import { readTreeFiles } from './photos.ts'

let server: TestServer
let id: number
let jean: number
const content = file(...witnesses, '0 @NO5@ OBJE', '1 FILE acte.png', '2 FORM image/png')
const personId = async (name: string) => (await server.people(id, name))[0]!.id
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, content)
  jean = await personId('jean')
})
afterEach(() => server.close())

const folder = () => join(server.dataDir, 'trees', String(id), 'photos')
const filesIn = () => (existsSync(folder()) ? readdirSync(folder()).sort() : [])
const about = async (one = jean) => (await server.details(id, one)).about.media
const portraitOf = async (one = jean) => (await server.compact(id)).people.find((each) => each.id === one)!.portrait
const contentOf = () => Object.fromEntries(Object.entries(dumpTree(server.db, id)).filter(([name]) => !['changes', 'change_records', 'trees'].includes(name)))
const read = async (path: string) => {
  const response = await server.app.request(path)
  return { status: response.status, type: response.headers.get('content-type'), content: Buffer.from(await response.arrayBuffer()) }
}
const addedPhoto = async (caption = '', label = 'photo', one = jean) => {
  await server.addPhoto(id, one, caption, tinyJpeg(label))
  return (await about(one)).at(-1)!
}

describe('photos d’une personne', () => {
  it('s’ajoutent avec leur légende, et se voient sur la fiche', async () => {
    const { version } = await server.tree(id)
    const answer = await server.addPhoto(id, jean, ' Au moulin ', tinyJpeg('moulin'))
    expect(answer).toMatchObject({ status: 200, body: { changeId: expect.any(Number) } })
    expect(answer.body.tree.version).not.toBe(version)
    const [photo] = await about()
    expect(photo).toMatchObject({ title: 'Au moulin', caption: 'Au moulin', kind: 'image', state: 'stored' })
    expect(await read(`/api/trees/${id}/media/${photo!.recordId}/0`)).toEqual({ status: 200, type: 'image/jpeg', content: tinyJpeg('moulin') })
    expect((await server.history(id, jean)).changes[0]).toMatchObject({ records: [{ personIds: [jean], lines: [{ label: 'Photo', after: '« Au moulin »' }] }], state: 'undoable' })
  })

  it('changent de légende et se retirent', async () => {
    const [first, second] = [await addedPhoto('Un'), await addedPhoto('Deux')]
    await server.editPhotos(id, jean, { kind: 'caption', recordId: first.recordId, caption: 'Premier' })
    expect((await about()).map(({ caption }) => caption)).toEqual(['Premier', 'Deux'])
    await server.editPhotos(id, jean, { kind: 'remove', recordId: second.recordId })
    expect((await about()).map(({ caption }) => caption)).toEqual(['Premier'])
    expect((await read(`/api/trees/${id}/media/${second.recordId}/0`)).status).toBe(404)
  })

  it('s’annulent à l’identique, et se rétablissent', async () => {
    const before = contentOf()
    const { body: added } = await server.addPhoto(id, jean, 'Au moulin')
    const with1 = contentOf()
    const undone = await server.undo(id, added.changeId!)
    expect(contentOf()).toEqual(before)
    await server.undo(id, undone.body.changeId)
    expect(contentOf()).toEqual(with1)
    const [photo] = await about()
    const removed = await server.editPhotos(id, jean, { kind: 'remove', recordId: photo!.recordId })
    expect(contentOf()).toEqual(before)
    await server.undo(id, removed.body.changeId)
    expect(contentOf()).toEqual(with1)
    expect((await read(`/api/trees/${id}/media/${photo!.recordId}/0`)).status).toBe(200)
  })

  it('sont refusées si le fichier n’en est pas une, sans rien laisser', async () => {
    const before = snapshot(server, id)
    expect((await server.addPhoto(id, jean, '', tinyPng)).status).toBe(400)
    expect((await server.addPhoto(id, jean, '', Buffer.from('<svg onload="x">'))).status).toBe(400)
    expect((await server.addPhoto(id, jean, '', Buffer.concat([tinyJpeg(), Buffer.alloc(MAX_PHOTO_SIZE + 100_000)]))).status).toBe(413)
    expect((await server.sendForm(`/trees/${id}/people/${jean}/photos`, { caption: 'x' })).status).toBe(400)
    expect((await server.addPhoto(id, 999_999)).status).toBe(404)
    expect({ ...snapshot(server, id), files: [] }).toEqual({ ...before, files: [] })
    expect(filesIn()).toEqual([])
  })

  it('refusent un changement fait sur une version dépassée', async () => {
    const photo = await addedPhoto('Un')
    const { revision } = (await server.details(id, jean)).editable![0]!
    await server.editPhotos(id, jean, { kind: 'caption', recordId: photo.recordId, caption: 'Deux' })
    const files = filesIn()
    const send = (edit: unknown) => server.call('POST', `/trees/${id}/people/${jean}/photo-edits`, { revision, edit })
    expect((await send({ kind: 'remove', recordId: photo.recordId })).status).toBe(409)
    expect((await send({ kind: 'autre' })).status).toBe(400)
    const portrait = await server.sendForm(`/trees/${id}/people/${jean}/portrait`, { photo: tinyJpeg(), revision, recordId: String(photo.recordId), left: '0', top: '0', size: '10' })
    expect(portrait.status).toBe(409)
    expect(filesIn()).toEqual(files)
  })
})

describe('portrait', () => {
  it('apparaît dans l’arbre, change d’adresse quand il change, et revient aux initiales', async () => {
    const photo = await addedPhoto()
    expect(await portraitOf()).toBeUndefined()
    expect((await server.choosePortrait(id, jean, photo.recordId, tinyJpeg('visage'))).status).toBe(200)
    const url = (await portraitOf())!
    expect(await read(url)).toMatchObject({ status: 200, type: 'image/jpeg', content: tinyJpeg('visage') })
    expect((await server.details(id, jean)).portrait).toEqual({ recordId: photo.recordId, crop: { left: 0, top: 10, size: 200 } })
    await server.choosePortrait(id, jean, photo.recordId, tinyJpeg('autre'))
    expect(await portraitOf()).not.toBe(url)
    const { body } = await server.editPhotos(id, jean, { kind: 'no-portrait' })
    expect(await portraitOf()).toBeUndefined()
    await server.undo(id, body.changeId)
    expect((await read((await portraitOf())!)).content).toEqual(tinyJpeg('autre'))
  })

  it('part avec sa photo, et revient avec elle', async () => {
    const photo = await addedPhoto()
    await server.choosePortrait(id, jean, photo.recordId)
    const { body } = await server.editPhotos(id, jean, { kind: 'remove', recordId: photo.recordId })
    expect(await portraitOf()).toBeUndefined()
    await server.undo(id, body.changeId)
    expect(await portraitOf()).toBeDefined()
  })

  it('ne se prend que sur une image de la fiche', async () => {
    const other = await addedPhoto('', 'photo', await personId('anne'))
    expect((await server.choosePortrait(id, jean, other.recordId)).status).toBe(400)
    expect((await server.choosePortrait(id, jean, 999_999)).status).toBe(400)
    expect(filesIn()).toHaveLength(1)
  })
})

describe('supprimer une fiche', () => {
  it('emporte ses photos, et l’annulation les remet avec le portrait', async () => {
    const photo = await addedPhoto('Au moulin')
    await server.choosePortrait(id, jean, photo.recordId)
    await server.mark(id, jean, 'job')
    const before = contentOf()
    const { status, body } = await server.relate(id, { kind: 'delete', personId: jean })
    expect(status).toBe(200)
    expect(server.db.$client.prepare(`SELECT count(*) AS n FROM records WHERE tree_id = ? AND kind = 'OBJE'`).get(id)).toEqual({ n: 1 })
    expect((await read(`/api/trees/${id}/media/${photo.recordId}/0`)).status).toBe(404)
    await server.undo(id, body.changeId)
    expect(contentOf()).toEqual(before)
    expect((await read((await portraitOf())!)).status).toBe(200)
  })
})

describe('réimport', () => {
  const reimport = async (text: string | Uint8Array, answers = {}) => {
    const job = await server.importFile(id, text)
    expect(await server.confirm(id, answers)).toBeNull()
    return job
  }

  it('garde les photos, les légendes et le portrait, même si un identifiant est déjà pris', async () => {
    const photo = await addedPhoto('Au moulin')
    await server.choosePortrait(id, jean, photo.recordId)
    const xref = server.db.$client.prepare('SELECT xref FROM records WHERE id = ?').pluck().get(photo.recordId) as string
    for (let turn = 0; turn < 2; turn++) {
      const job = await reimport(content.replace('0 @NO5@ OBJE', `0 ${xref} OBJE`).replace('12 MAR 1802', '13 MAR 1802'))
      // Ajouter une photo n'est pas une modification que le fichier remplacerait.
      expect(job).toMatchObject({ preview: { edited: 0, questions: [], before: { media: 2 }, after: { media: 2 } } })
      const [kept, ...others] = await about()
      expect(others).toEqual([])
      expect(kept).toMatchObject({ recordId: photo.recordId, caption: 'Au moulin' })
      expect((await read(`/api/trees/${id}/media/${photo.recordId}/0`)).content).toEqual(tinyJpeg())
      expect((await read((await portraitOf())!)).status).toBe(200)
      expect((await server.details(id, jean)).portrait?.recordId).toBe(photo.recordId)
      expect((await server.people(id, 'jean'))[0]!.life).toContain('1802')
    }
    // Les photos remises en place restent modifiables.
    expect((await server.editPhotos(id, jean, { kind: 'caption', recordId: photo.recordId, caption: 'Ailleurs' })).status).toBe(200)
    expect((await server.importFile(id, content))).toMatchObject({ preview: { edited: 0 } })
  })

  it('retrouve l’image importée d’un portrait par son nom de fichier', async () => {
    const lines = (xref: string) => file(...person('I1', 'Paul /Témoin/', '1800'), `1 OBJE @${xref}@`, '0 @O9@ OBJE', '1 FILE autre.png', '2 FORM image/png', `0 @${xref}@ OBJE`, '1 FILE paul.png', '2 FORM image/png')
    const archive = (xref: string) => buildZip([{ name: 'gedcom.ged', content: lines(xref) }, { name: 'paul.png', content: tinyPng }, { name: 'autre.png', content: tinyPng }])
    id = await server.createTree()
    await server.importFile(id, archive('O1'))
    const paul = await personId('paul')
    expect((await server.choosePortrait(id, paul, (await about(paul))[0]!.recordId)).status).toBe(200)
    await reimport(archive('O4'))
    const [image] = await about(paul)
    expect((await server.details(id, paul)).portrait?.recordId).toBe(image!.recordId)
    // Une image importée ne se retire pas d'ici.
    expect((await server.editPhotos(id, paul, { kind: 'remove', recordId: image!.recordId })).status).toBe(400)
    await reimport(file(...person('I1', 'Paul /Témoin/', '1800')))
    expect(await portraitOf(paul)).toBeDefined()
    expect((await server.details(id, paul)).portrait).toBeUndefined()
  })

  it('annonce une personne photographiée qui n’est plus dans le fichier, et la garde sauf avis contraire', async () => {
    await addedPhoto()
    const job = await server.importFile(id, file(...person('I8', 'Rose /Modèle/', '1780')))
    expect(job).toMatchObject({ preview: { questions: [{ person: { id: jean }, hasPhotos: true, isMarked: false }] } })
    expect((await server.points(id, 'removed')).items).toMatchObject([{ choice: 'file' }, { choice: 'file' }, { recordId: jean, hasPhotos: true, choice: 'mine' }])
    await server.confirm(id)
    const images = server.db.$client.prepare(`SELECT count(*) FROM records WHERE tree_id = ? AND kind = 'OBJE'`).pluck()
    expect(images.get(id)).toBe(1)
    expect(await about()).toHaveLength(1)
    await server.goBack(id)
    await server.importFile(id, file(...person('I8', 'Rose /Modèle/', '1780')))
    await server.confirm(id, {}, { [`-${jean}`]: 'file' })
    expect(images.get(id)).toBe(0)
  })
})

describe('fichiers', () => {
  const tidy = async () => {
    for (const name of filesIn()) utimesSync(join(folder(), name), 0, 0)
    await tidyTreeFiles(server.dataDir, id, readTreeFiles(server.db, id))
  }

  it('gardent ce qui peut encore se rétablir, jusqu’au deuxième import suivant', async () => {
    const [kept, removed] = [await addedPhoto('Gardée'), await addedPhoto('Retirée')]
    await server.choosePortrait(id, jean, kept.recordId)
    await server.editPhotos(id, jean, { kind: 'remove', recordId: removed.recordId })
    await tidy()
    expect(filesIn()).toHaveLength(3)
    // Après un import, on peut encore revenir à l'état d'avant, puis annuler le retrait.
    for (const left of [3, 2]) {
      await server.importFile(id, content)
      await server.confirm(id)
      await tidy()
      expect(filesIn()).toHaveLength(left)
    }
    expect((await read(`/api/trees/${id}/media/${kept.recordId}/0`)).status).toBe(200)
    expect((await read((await portraitOf())!)).status).toBe(200)
  })

  it('survivent à un redémarrage, et partent avec l’arbre', async () => {
    const photo = await addedPhoto()
    await tidy()
    server.db.$client.close()
    server = await startTestServer({ dataDir: server.dataDir })
    expect((await read(`/api/trees/${id}/media/${photo.recordId}/0`)).status).toBe(200)
    await server.call('DELETE', `/trees/${id}`)
    expect(existsSync(folder())).toBe(false)
  })
})

describe('partage', () => {
  let owner: Browser
  beforeEach(async () => {
    server.close()
    server = await startTestServer({ access })
    owner = new Browser(server)
    await owner.signIn(ownerProfile)
    id = ((await (await owner.request('POST', '/api/trees', { name: 'Fictif', color: 'teal' })).json()) as TreeSummary).id
    await server.app.request(`${access.publicUrl}/api/trees/${id}/import?name=a.gdz`, {
      method: 'POST', headers: { ...headersOf(owner), 'content-type': 'application/octet-stream' }, body: Buffer.from(livingArchive),
    })
    await expect.poll(async () => (await get<TreeSummary>(owner, '')).job).toBeNull()
  })
  const headersOf = (one: Browser) => ({ host: new URL(access.publicUrl).host, origin: access.publicUrl, cookie: one.cookie })
  const get = async <T>(one: Browser, path: string) => (await (await one.request('GET', `/api/trees/${id}${path}`)).json()) as T
  const post = (one: Browser, path: string, fields: Record<string, string | Uint8Array>) =>
    server.app.request(`${access.publicUrl}/api/trees/${id}${path}`, { method: 'POST', headers: headersOf(one), body: photoForm(fields) })
  const idOf = async (name: string) => (await get<{ people: { id: number; given: string }[] }>(owner, '/compact')).people.find(({ given }) => given === name)!.id
  async function picture(name: string, caption: string) {
    const one = await idOf(name)
    expect((await post(owner, `/people/${one}/photos`, { photo: tinyJpeg(), caption })).status).toBe(200)
    const { about: { media }, editable } = await get<PersonDetails>(owner, `/people/${one}`)
    const { recordId } = media.at(-1)!
    expect((await post(owner, `/people/${one}/portrait`, { photo: tinyJpeg(), revision: editable![0]!.revision, recordId: String(recordId), left: '0', top: '0', size: '9' })).status).toBe(200)
    return { one, recordId }
  }
  async function guest(role: string, seesLiving: boolean) {
    await owner.request('POST', `/api/trees/${id}/shares`, { email: 'cousine@example.com', role, seesLiving })
    const browser = new Browser(server)
    await browser.signIn({ sub: 'google-cousine', email: 'cousine@example.com' })
    return browser
  }
  const portraits = async (one: Browser) => (await get<{ people: { id: number; portrait?: string }[] }>(one, '/compact')).people.flatMap(({ id: own, portrait }) => (portrait ? [own] : []))

  it('masque les photos et les portraits des personnes vivantes, et ceux des défunts où elles sont nommées', async () => {
    const paul = await picture('Paul', 'Au bois')
    const anne = await picture('Anne', 'Avec Léa')
    const lea = await picture('Léa', 'En vacances')
    const cousine = await guest('reader', false)
    expect(await portraits(owner)).toEqual([paul.one, anne.one, lea.one])
    expect(await portraits(cousine)).toEqual([paul.one])
    for (const [{ one, recordId }, status] of [[paul, 200], [anne, 404], [lea, 404]] as const) {
      expect((await cousine.request('GET', `/api/trees/${id}/people/${one}/portrait`)).status).toBe(status)
      expect((await cousine.request('GET', `/api/trees/${id}/media/${recordId}/0`)).status).toBe(status)
    }
    expect(JSON.stringify(await get(cousine, `/people/${anne.one}`))).not.toMatch(/Avec|Léa/)

    await owner.request('POST', `/api/trees/${id}/shares`, { email: 'cousine@example.com', role: 'reader', seesLiving: true })
    expect(await portraits(cousine)).toEqual([paul.one, anne.one, lea.one])
    expect((await cousine.request('GET', `/api/trees/${id}/people/${lea.one}/portrait`)).status).toBe(200)
  })

  it('laisse un invité « Modification » ajouter des photos s’il voit les personnes vivantes, et lui seul', async () => {
    const one = await idOf('Paul')
    const routes = async (browser: Browser) => [
      (await post(browser, `/people/${one}/photos`, { photo: tinyJpeg(), caption: '' })).status,
      (await post(browser, `/people/${one}/portrait`, {})).status,
      (await browser.request('POST', `/api/trees/${id}/people/${one}/photo-edits`, {})).status,
    ]
    const cousine = await guest('reader', true)
    expect(await routes(cousine)).toEqual([403, 403, 403])
    await owner.request('POST', `/api/trees/${id}/shares`, { email: 'cousine@example.com', role: 'editor', seesLiving: false })
    expect(await routes(cousine)).toEqual([403, 403, 403])
    await owner.request('POST', `/api/trees/${id}/shares`, { email: 'cousine@example.com', role: 'editor', seesLiving: true })
    expect(await routes(cousine)).toEqual([200, 400, 400])
  })
})
