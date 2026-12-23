import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blankAct } from '../../core/edit/acts.ts'
import { actEntry, cited, someone } from '../../tests/support/acts.ts'
import { fictionalArchive, file, located, person, tinyJpeg, tinyPng, witnesses } from '../../tests/support/family.ts'
import { parseGedcom } from '../../core/gedcom/parse.ts'
import { toLines } from '../../tests/support/gedcom.ts'
import { contentOf } from '../../tests/support/same-tree.ts'
import { dumpTree, startTestServer, temporaryFolder, type TestServer } from '../../tests/support/server.ts'
import { buildZip } from '../../tests/support/zip.ts'
import { readArchive } from '../gedcom/archive.ts'
import { writeArchive } from './zip.ts'

let server: TestServer
beforeEach(async () => {
  server = await startTestServer()
})
afterEach(() => server.close())

const staging = () => readdirSync(join(server.dataDir, 'staging'))
/** Importe un export dans un nouvel arbre. */
const reimport = async (content: Uint8Array) => {
  const id = await server.createTree('Arbre relu')
  expect(await server.importFile(id, content)).toBeNull()
  return id
}
const linesOf = (content: Uint8Array) => toLines(parseGedcom(content).records)
const idOf = async (id: number, name: string) => (await server.people(id, name))[0]!.id

/** Un arbre importé, puis complété dans l'application : photo, portrait, acte, racine, lacune ignorée et lieux placés. */
async function completeTree() {
  const id = await server.createTree('Famille : Témoin')
  const lines = [...witnesses.slice(0, 2), '1 OBJE @O1@', ...witnesses.slice(2), '1 _PERSO gardé', '0 @O1@ OBJE', '1 FILE vues/mon%20acte.png', '2 FORM image/png']
  await server.importFile(id, buildZip([{ name: 'gedcom.ged', content: file(...lines) }, { name: 'vues/mon acte.png', content: tinyPng }]), 'a.gdz')
  const jean = await idOf(id, 'jean')
  expect((await server.saveAct(id, actEntry(jean, { tag: 'DEAT', date: '3 février 1850', place: 'Testigny' }, {
    fields: { ...blankAct(), repository: 'Archives fictives', callNumber: '3 E 12', view: '43', link: 'https://exemple.fr/43', transcription: 'L’an dix\n@ici' },
    cited: [cited({ id: await idOf(id, 'pierre') }, 'father', { life: 'dead' }), cited(someone('Luc'), 'declarant', { job: 'maçon' })],
  }), [tinyJpeg('acte')])).status).toBe(200)
  await server.addPhoto(id, jean, 'Au jardin', tinyJpeg('jardin'))
  const photo = (await server.details(id, jean)).about.media.find(({ title }) => title === 'Au jardin')!
  expect((await server.choosePortrait(id, jean, photo.recordId, tinyJpeg('visage'))).status).toBe(200)
  await server.mark(id, jean, 'job')
  await server.mark(id, await idOf(id, 'pierre'), 'father')
  await server.call('PATCH', `/trees/${id}`, { rootId: jean })
  expect((await server.locate(id, 'Testigny', [48.5, -1.25], false)).status).toBe(204)
  return { id, jean }
}

describe('exporter un arbre', () => {
  it('un GDZ réimporté dans un nouvel arbre redonne le même arbre, images et réglages compris', async () => {
    const { id } = await completeTree()
    const before = dumpTree(server.db, id)
    const { content, result, headers } = await server.exportTree(id)
    expect(dumpTree(server.db, id)).toEqual(before)
    expect(result).toMatchObject({ fileName: expect.stringMatching(/^Famille Témoin \d{4}-\d\d-\d\d\.gdz$/), size: content.length, missing: 0, leftOut: 0, losses: [], counts: { individuals: 5, families: 1, images: 3 } })
    expect(headers.get('content-disposition')).toMatch(/^attachment; filename\*=UTF-8''Famille%20T%C3%A9moin/)

    const next = await reimport(content)
    // Un lien vers une fiche absente du fichier d'origine devient un lien vide, comme la norme le demande.
    const expected = contentOf(server, id)
    expected.records = expected.records.map((line) => line.replace('@I9@', '@VOID@'))
    expect(contentOf(server, next)).toEqual(expected)
    expect((await server.report(next)).unknownTags.map(({ path }) => path)).toEqual(['FAM._PERSO'])
    expect((await server.report(next)).media).toMatchObject({ missing: 0, unused: 0 })
    // Un second tour ne change plus rien.
    const again = await reimport((await server.exportTree(next)).content)
    expect(contentOf(server, again)).toEqual(expected)
  })

  it('un grand arbre fictif fait le même aller et retour', async () => {
    const id = await server.createTree()
    await server.importFile(id, fictionalArchive(300, 7).archive)
    const { content, result } = await server.exportTree(id)
    expect(contentOf(server, await reimport(content))).toEqual(contentOf(server, id))
    expect(result.counts.individuals).toBe(300)
  })

  it('un .ged seul laisse les images et le dit', async () => {
    const { id } = await completeTree()
    const { content, result } = await server.exportTree(id, 'ged7')
    expect(result).toMatchObject({ leftOut: 3, counts: { images: 0 }, losses: [{ label: 'Portrait choisi dans l’application', count: 1 }] })
    const [a, b] = [contentOf(server, id), contentOf(server, await reimport(content))]
    for (const key of ['names', 'events', 'family_members', 'exemptions', 'place_positions', 'root'] as const) expect(b[key as 'root']).toEqual(a[key as 'root'])
  })

  it('un 5.5.1 garde personnes, liens, dates et actes', async () => {
    const { id } = await completeTree()
    const { content, result } = await server.exportTree(id, 'ged551')
    expect(result.losses.map(({ label }) => label)).toContain('Témoin, parrain ou proche cité dans un événement, écrit dans une note')
    const next = await reimport(content)
    const [a, b] = [contentOf(server, id), contentOf(server, next)]
    for (const key of ['names', 'family_members', 'exemptions', 'place_positions', 'root'] as const) expect(b[key as 'root']).toEqual(a[key as 'root'])
    const { acts } = await server.acts(next)
    expect((await server.act(next, acts.at(-1)!.id)).fields).toMatchObject({ callNumber: '3 E 12', view: '43', link: 'https://exemple.fr/43', transcription: 'L’an dix\n@ici' })
  })

  it('exporte les ancêtres ou les descendants d’une personne', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...witnesses))
    const namesIn = (content: Uint8Array) => linesOf(content).filter((line) => line.startsWith('1 NAME')).map((line) => line.slice(7))
    const { content } = await server.exportTree(id, 'ged7', { kind: 'ancestors', personId: await idOf(id, 'jean') })
    expect(namesIn(content)).toEqual(['Pierre /Témoin/', 'Anne /Fictif/', 'Jean /Témoin/'])
    expect(linesOf(content)).toContain('3 PHRASE Rose Modèle')
    expect(namesIn((await server.exportTree(id, 'ged7', { kind: 'descendants', personId: await idOf(id, 'pierre') })).content)).toEqual(['Pierre /Témoin/', 'Anne /Fictif/', 'Jean /Témoin/'])
    expect(namesIn((await server.exportTree(id, 'ged7', { kind: 'descendants', personId: await idOf(id, 'rose') })).content)).toEqual(['Rose /Modèle/'])
    await expect(server.exportTree(id, 'ged7', { kind: 'ancestors', personId: 999_999 })).rejects.toThrow('Cette personne n’est plus dans l’arbre.')
  })

  it('un brouillon ne sort jamais', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...located, ...person('I2', 'Secret /Brouillon/')))
    server.db.$client.prepare("UPDATE records SET status = 'draft' WHERE tree_id = ? AND xref = '@I2@'").run(id)
    expect(linesOf((await server.exportTree(id, 'ged7')).content).join()).not.toContain('Brouillon')
  })

  it('réimporter dans le même arbre garde sa racine et ses lieux', async () => {
    const { id, jean } = await completeTree()
    const { content } = await server.exportTree(id)
    await server.locate(id, 'Testigny', [10, 20], false)
    await server.call('PATCH', `/trees/${id}`, { rootId: await idOf(id, 'anne') })
    await server.importFile(id, content)
    expect(await server.confirm(id)).toBeNull()
    expect(await server.tree(id)).toMatchObject({ root: { id: await idOf(id, 'anne') } })
    expect(Object.values((await server.compact(id)).positions!)).toEqual([expect.objectContaining({ at: [10, 20] })])
    expect((await server.app.request(`/api/trees/${id}/people/${jean}/portrait`)).status).toBe(200)
  })

  it('un portrait refusé ne bloque pas l’import', async () => {
    const { id } = await completeTree()
    const { content } = await server.exportTree(id)
    const path = join(server.dataDir, 'essai.gdz')
    writeFileSync(path, content)
    const { gedcom, files } = await readArchive(path)
    const next = await reimport(buildZip([{ name: 'gedcom.ged', content: gedcom }, ...files.map((name) => ({ name, content: 'pas une image' }))]))
    expect((await server.compact(next)).people.some((one) => 'portrait' in one && one.portrait)).toBe(false)
  })

  it('garde un seul fichier par arbre, et l’efface avec lui', async () => {
    const id = await server.createTree()
    expect((await server.call('POST', `/trees/${id}/export`, { format: 'gdz', branch: { kind: 'all' } })).status).toBe(409)
    await server.importFile(id, file(...witnesses))
    for (const body of [{ format: 'pdf', branch: { kind: 'all' } }, { format: 'gdz' }, { format: 'gdz', branch: { kind: 'ancestors' } }]) {
      expect((await server.call('POST', `/trees/${id}/export`, body)).status).toBe(400)
    }
    await server.exportTree(id)
    const first = (await server.call('GET', `/trees/${id}/export`)).body.id as string
    await server.exportTree(id, 'ged7')
    expect(staging()).toHaveLength(1)
    expect((await server.app.request(`/api/trees/${id}/export/${first}`)).status).toBe(404)
    await server.call('DELETE', `/trees/${id}`)
    expect(staging()).toEqual([])
  })
})

describe('archive', () => {
  it('relit ce qui est écrit, et refuse d’écraser un fichier', async () => {
    const folder = temporaryFolder()
    const [image, target] = [join(folder, 'image'), join(folder, 'a.gdz')]
    writeFileSync(image, Buffer.alloc(3_000_000, 7))
    const write = () => writeArchive(target, Buffer.from('0 HEAD'), [{ entry: 'été/photo.jpg', path: image }], new Date())
    write()
    const { gedcom, files } = await readArchive(target)
    expect([Buffer.from(gedcom).toString(), files]).toEqual(['0 HEAD', ['été/photo.jpg']])
    expect(write).toThrow()
    expect(existsSync(target)).toBe(true)
  })
})
