import { describe, expect, it } from 'vitest'
import { encode, gedcom, toLines } from '../../tests/support/gedcom.ts'
import { APP_TAGS, takeAppLines, type AppLines } from './app-lines.ts'
import { exportFileName, prepareExport, type ExportFormat, type ExportSource } from './export.ts'
import { parseGedcom } from './parse.ts'
import { reportOn } from './report.ts'
import { writeGedcom } from './serialize.ts'

const PHOTO = '123456789012345678901234.jpg'
const PORTRAIT = '223456789012345678901234.jpg'
const LINES = [
  '0 @I1@ INDI', '1 NAME Anna /Exemple/', '1 _PORTRAIT photos/' + PORTRAIT, '2 OBJE @O2@', '3 CROP', '4 TOP 1', '4 LEFT 2', '4 HEIGHT 50', '4 WIDTH 50',
  '1 BIRT', '2 DATE 3 MAR 1802', '2 PLAC Le Bourg, , , Pays Fictif', '2 ASSO @I4@', '3 ROLE FATH', '3 _LIFE DEAD', '2 SOUR @S1@', '1 OBJE @O1@', '1 OBJE @O2@', '2 TITL Au jardin', '1 FAMC @F1@', '1 FAMS @F2@',
  '0 @I2@ INDI', '1 NAME Paul /Exemple/', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Marc /Autre/', '1 FAMS @F2@',
  '0 @I4@ INDI', '1 NAME Luc /Témoin/',
  '0 @I5@ INDI', '1 NAME Rose /Exemple/', '1 FAMC @F2@',
  '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@',
  '0 @F2@ FAM', '1 HUSB @I3@', '1 WIFE @I1@', '1 CHIL @I5@', '1 MARR', '2 SOUR @S2@',
  '0 @S1@ SOUR', '1 TITL Registre', '1 _REGISTER 4E 12', '1 _VIEW 33/210', '1 _LINK https://exemple.fr/vue', '1 NOTE Acte abîmé',
  '0 @S2@ SOUR', '1 TITL Autre registre', '1 REPO @R1@',
  '0 @R1@ REPO', '1 NAME Archives fictives',
  '0 @O1@ OBJE', '1 FILE vues/mon%20chat.png', '2 FORM image/png',
  '0 @O2@ OBJE', '1 FILE photos/' + PHOTO, '2 FORM image/jpeg',
]
/** Arbre tel que la base le garde : l'identifiant interne d'une fiche est son rang, plus 100. */
function source(lines: readonly string[] = LINES, more: Partial<ExportSource> = {}): ExportSource {
  const records = parseGedcom(encode(gedcom('7.0', ...lines))).records.filter(({ tag }) => tag !== 'TRLR').map((structure, rank) => ({ id: 100 + rank, structure }))
  const idOf = (xref: string) => records.find(({ structure }) => structure.xref === xref)?.id ?? 0
  return {
    records,
    media: [
      { recordId: idOf('@O1@'), path: 'vues/mon%20chat.png', state: 'stored', storedName: '1.png' },
      { recordId: idOf('@O2@'), path: `photos/${PHOTO}`, state: 'stored', storedName: PHOTO },
    ],
    rootId: idOf('@I1@'), ignored: new Map([[idOf('@I2@'), ['birth']]]), places: [
      { place: 'Le Bourg, Pays Fictif', latitude: 48.5, longitude: -1.25, isApproximate: false },
      { place: 'Ailleurs', latitude: 1, longitude: 2, isApproximate: null },
    ],
    ...more,
  }
}
const DATE = new Date('2026-12-22T18:05:09Z')
const run = (format: ExportFormat, from = source(), branch?: { people: ReadonlySet<number>; families: ReadonlySet<number> }) => {
  const prepared = prepareExport(from, { format, date: DATE, ...(branch && { branch }) })
  return { ...prepared, lines: toLines(prepared.records), text: [...writeGedcom(prepared.records, format === 'ged551' ? '5.5.1' : '7.0')].join('') }
}
/** Relit un fichier exporté comme le fait l'import. */
const reread = (text: string, files: readonly { entry: string }[] = []) => {
  const dataset = parseGedcom(encode(text))
  const names = files.map(({ entry }) => entry)
  const state: AppLines = takeAppLines(dataset, names)
  return { lines: toLines(dataset.records.slice(1, -1)), head: toLines(dataset.records.slice(0, 1)), state, report: reportOn(dataset, names, APP_TAGS) }
}

describe('préparer un export', () => {
  it('date le fichier et nomme l’application', () => {
    expect(run('ged7').lines.slice(0, 8)).toEqual(['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SOUR GENEALOGIE_WEB', '2 NAME Généalogie', '1 DATE 22 DEC 2026', '2 TIME 18:05:09Z', '1 _ROOT @I1@'])
  })
  it('double les lignes propres à l’application', () => {
    const { lines } = run('gdz')
    expect(lines).toEqual(expect.arrayContaining([
      '1 NOTE Registre : 4E 12⏎Vue : 33/210⏎Adresse : https://exemple.fr/vue', '3 NOTE Décédé à cette date, d’après l’acte', '1 _REGISTER 4E 12', '3 _LIFE DEAD', '4 LATI N48.5', '4 LONG W1.25',
    ]))
  })
  it('range les images de l’archive et leur donne un nom clair', () => {
    const { files, lines, counts } = run('gdz')
    expect(files).toEqual([
      { entry: 'vues/mon chat.png', storedName: '1.png', isPhoto: false },
      { entry: expect.stringMatching(/^images\/photo-\d+\.jpg$/), storedName: PHOTO, isPhoto: true },
      { entry: 'images/portrait-101.jpg', storedName: PORTRAIT, isPhoto: true },
    ])
    expect(lines).toContain('1 _PORTRAIT @P101@')
    // Le portrait est la première image de la fiche.
    expect(lines.filter((line) => line.startsWith('1 OBJE'))[0]).toBe('1 OBJE @P101@')
    expect(lines.join()).not.toContain('photos/')
    expect(counts).toEqual({ individuals: 5, families: 2, sources: 2, images: 2 })
  })
  it('sans archive, laisse le portrait et le dit', () => {
    const { files, lines, losses } = run('ged7')
    expect(files).toEqual([])
    expect(lines.join()).not.toMatch(/PORTRAIT|portrait/)
    expect(losses).toEqual([{ label: 'Portrait choisi dans l’application', count: 1, isKept: false }])
  })
  it('un fichier relu redonne les mêmes fiches et les mêmes réglages', () => {
    const { text, files } = run('gdz')
    const { lines, state, report } = reread(text, files)
    const photo = files.find(({ entry }) => entry.startsWith('images/photo'))!.entry
    expect(lines).toEqual(LINES.map((line) => line.replace(`photos/${PORTRAIT}`, 'images/portrait-101.jpg').replace(`photos/${PHOTO}`, photo)))
    expect(state).toMatchObject({ root: '@I1@', places: source().places, portraits: [{ entry: 'images/portrait-101.jpg' }] })
    expect([...state.ignored]).toEqual([['@I2@', ['birth']]])
    expect(report.unknownTags).toEqual([])
    expect(report.lines.interpreted + report.lines.kept + report.lines.unreadable).toBe(report.lines.total)
  })
  it('un double changé ailleurs n’est pas retiré', () => {
    expect(reread(run('ged7').text.replace('NOTE Registre : 4E 12', 'NOTE Registre : 4E 13')).lines.filter((line) => line.startsWith('1 NOTE'))).toHaveLength(2)
  })
  it('corrige les identifiants et les liens que la norme refuse', () => {
    const { lines } = run('ged7', source(['0 @é-1@ INDI', '1 FAMS @F9@', '1 ASSO @é-1@', '2 ROLE WITN', '0 @I1@ INDI', '1 NAME A', '0 @I1@ INDI', '1 NAME B'], { media: [], places: [], ignored: new Map() }))
    expect(lines.slice(8)).toEqual(['0 @INDI_1@ INDI', '1 FAMS @VOID@', '1 ASSO @INDI_1@', '2 ROLE WITN', '0 @I1@ INDI', '1 NAME A', '0 @INDI_2@ INDI', '1 NAME B', '0 TRLR'])
  })
  it('garde une branche, ce qu’elle cite, et le nom des témoins restés dehors', () => {
    const from = source()
    const id = (xref: string) => from.records.find(({ structure }) => structure.xref === xref)!.id
    const { lines, counts, missing } = run('gdz', from, { people: new Set([id('@I1@'), id('@I2@')]), families: new Set([id('@F1@')]) })
    expect(lines.filter((line) => line.startsWith('0 @'))).toEqual(['0 @I1@ INDI', '0 @I2@ INDI', '0 @F1@ FAM', '0 @S1@ SOUR', '0 @O1@ OBJE', '0 @O2@ OBJE', '0 @P101@ OBJE'])
    expect(lines).toEqual(expect.arrayContaining(['2 ASSO @VOID@', '3 PHRASE Luc Témoin']))
    expect(lines).not.toContain('1 FAMS @F2@')
    expect(lines.join()).not.toContain('Ailleurs')
    expect([counts.individuals, missing]).toEqual([2, 0])
  })
  it('compte les images absentes', () => {
    const { media, ...rest } = source()
    expect(run('gdz', { ...rest, media: [{ ...media[0]!, state: 'missing', storedName: null }] })).toMatchObject({ missing: 1, counts: { images: 0 } })
  })
  it('en 5.5.1, relu, garde les actes, la racine et les lieux', () => {
    const { lines, state } = reread(run('ged551').text)
    expect(lines).toEqual(expect.arrayContaining(['1 _REGISTER 4E 12', '1 _VIEW 33/210', '1 NOTE Acte abîmé', '2 NOTE Père : Luc Témoin⏎Décédé à cette date, d’après l’acte']))
    expect(lines.join()).not.toContain('Registre : 4E')
    expect(state).toMatchObject({ root: '@I1@', places: source().places })
  })
  it('nomme le fichier sans caractère interdit', () => {
    expect(exportFileName('Famille : A/B', 'gdz', '2026-12-22')).toBe('Famille A B 2026-12-22.gdz')
    expect(exportFileName('..', 'ged551', '2026-12-22')).toBe('Arbre 2026-12-22 (5.5.1).ged')
  })
})
