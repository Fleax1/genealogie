import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gedcom } from '../../tests/support/gedcom.ts'
import { generateTree } from '../../tests/support/tree.ts'
import { buildZip, type ZipFileInput } from '../../tests/support/zip.ts'
import { reportOn } from '../../core/gedcom/report.ts'
import { GedcomError } from '../../core/gedcom/model.ts'
import { ARCHIVE_LIMITS, readArchive } from './archive.ts'
import { readGedcomFile } from './read-file.ts'

const tree = { name: 'gedcom.ged', content: gedcom('7.0', '0 @I1@ INDI') }
let folder: string
let path: string

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'genealogie-archive-'))
  path = join(folder, 'arbre.gdz')
})
afterAll(() => rm(folder, { recursive: true }))

const save = (...files: ZipFileInput[]) => writeFile(path, buildZip(files))

describe('archives valides', () => {
  it('donnent les mêmes compteurs que le GEDCOM seul', async () => {
    const { gedcom: content, mediaFiles, expected } = generateTree({ individuals: 300 })
    await save({ name: 'gedcom.ged', content }, { name: 'actes/' }, ...mediaFiles.map((name) => ({ name, content: 'image' })))
    const { format, dataset, archiveFiles } = await readGedcomFile(path)
    expect(format).toBe('GDZ')
    expect(reportOn(dataset, archiveFiles)).toMatchObject({
      individuals: expected.individuals,
      families: expected.families,
      media: { records: expected.media, missing: 0, unused: 0 },
    })
  })

  it('se reconnaissent au contenu, pas à l’extension', async () => {
    const misnamed = join(folder, 'archive.ged')
    await writeFile(misnamed, buildZip([tree]))
    expect((await readGedcomFile(misnamed)).format).toBe('GDZ')
    await writeFile(path, tree.content)
    expect((await readGedcomFile(path)).format).toBe('GED')
  })
})

describe('archives piégées', () => {
  it.each<[string, ZipFileInput[], RegExp]>([
    ['un chemin qui remonte', [tree, { name: '../dehors.jpg' }], /en dehors/],
    ['un chemin qui remonte au milieu', [tree, { name: 'actes/../../dehors.jpg' }], /en dehors/],
    ['un chemin absolu', [tree, { name: '/etc/dehors' }], /en dehors/],
    ['un chemin Windows', [tree, { name: 'C:/dehors' }], /en dehors/],
    ['une barre inversée', [tree, { name: '..\\dehors.jpg' }], /en dehors/],
    ['un lien symbolique', [tree, { name: 'lien', content: '/etc', unixMode: 0o120777 }], /lien symbolique/],
    ['un mot de passe', [tree, { name: 'a.jpg', encrypted: true }], /mot de passe/],
    ['deux fichiers du même nom', [tree, tree], /même nom/],
    ['aucun gedcom.ged', [{ name: 'autre/gedcom.ged' }], /gedcom\.ged/],
    ['une taille sous-estimée', [{ ...tree, content: '0'.repeat(5_000_000), announcedSize: 10 }], /taille annoncée/],
    ['une taille surestimée', [{ ...tree, announcedSize: 10_000 }], /taille annoncée/],
    ['un contenu altéré', [{ ...tree, announcedCrc: 1 }], /abîmé/],
    ['un gedcom.ged démesuré', [{ ...tree, announcedSize: ARCHIVE_LIMITS.gedcomSize + 1 }], /trop volumineux/],
    [
      'un contenu total démesuré',
      [tree, { name: 'a', announcedSize: 3e9 }, { name: 'b', announcedSize: 3e9 }],
      /trop volumineux/,
    ],
  ])('avec %s sont refusées sans rien écrire', async (_, files, message) => {
    await save(...files)
    const before = await readdir(folder)
    const attempt = readArchive(path)
    await expect(attempt).rejects.toThrow(GedcomError)
    await expect(attempt).rejects.toThrow(message)
    expect(await readdir(folder)).toEqual(before)
  })

  it('avec trop de fichiers sont refusées', async () => {
    await save(tree, { name: 'a' }, { name: 'b' })
    await expect(readArchive(path, { ...ARCHIVE_LIMITS, entries: 2 })).rejects.toThrow(/plus de 2 fichiers/)
  })

  it('coupées ou vides sont refusées', async () => {
    await writeFile(path, buildZip([tree]).subarray(0, 60))
    await expect(readGedcomFile(path)).rejects.toThrow(/abîmé ou incomplet/)
    await save()
    await expect(readGedcomFile(path)).rejects.toThrow(/gedcom\.ged/)
  })
})
