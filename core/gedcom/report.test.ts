import { describe, expect, it } from 'vitest'
import { encode, parse } from '../../tests/support/gedcom.ts'
import { generateTree } from '../../tests/support/tree.ts'
import { parseGedcom } from './parse.ts'
import { reportOn } from './report.ts'

const report = (version: string, ...lines: string[]) => reportOn(parse(version, ...lines))
const isBalanced = ({ lines }: ReturnType<typeof reportOn>) =>
  lines.total === lines.interpreted + lines.kept + lines.unreadable

describe('compteurs', () => {
  it.each(['7.0', '5.5.1'] as const)('sont exacts sur un arbre fictif en %s', (version) => {
    const { gedcom, mediaFiles, expected } = generateTree({ individuals: 1500, version })
    const result = reportOn(parseGedcom(encode(gedcom)), mediaFiles)
    expect(result).toMatchObject({
      version,
      individuals: expected.individuals,
      families: expected.families,
      sources: expected.sources,
      media: { records: expected.media, files: expected.media, external: 0, missing: 0, unused: 0 },
      unknownTags: [],
      dates: { total: expected.dates, understood: expected.dates, notUnderstood: [] },
      links: { broken: 0, oneSided: 0, duplicateIds: 0 },
      loops: { count: 0 },
      lines: { total: expected.lines, interpreted: expected.lines, kept: 0, unreadable: 0 },
    })
  })
})

describe('tags inconnus', () => {
  it('sont listés par emplacement, et leur contenu compté comme conservé', () => {
    const result = report('7.0', '0 @I1@ INDI', '1 _CERT oui', '2 DATE 1802', '1 _CERT non', '1 HAIR brun', '1 PLAC ici', '0 @L1@ _LOC', '1 NAME lieu', '2 CONT suite')
    expect(result.unknownTags).toEqual([
      { path: 'INDI._CERT', isExtension: true, isPlausible: true, count: 2, firstLine: 6 },
      { path: 'INDI.HAIR', isExtension: false, isPlausible: false, count: 1, firstLine: 9 },
      { path: 'INDI.PLAC', isExtension: false, isPlausible: true, count: 1, firstLine: 10 },
      { path: '_LOC', isExtension: true, isPlausible: true, count: 1, firstLine: 11 },
    ])
    expect(result.lines).toMatchObject({ kept: 8, unreadable: 0 })
    expect(isBalanced(result)).toBe(true)
  })

  it('restent dans les données', () => {
    const { records } = parse('7.0', '0 @I1@ INDI', '1 _CERT oui', '2 DATE 1802')
    expect(records[1]?.children).toMatchObject([{ tag: '_CERT', payload: 'oui', children: [{ tag: 'DATE', payload: '1802' }] }])
  })

  it('reconnaît la structure d’un export Filae', () => {
    // Forme relevée dans un vrai export, valeurs inventées.
    const result = report('7.0',
      '0 @I1@ INDI', '1 NAME Zoé /Modèle/', '2 GIVN Zoé', '2 SURN Modèle', '1 SEX F', '1 BIRT', '2 DATE BEF 3 MAR 1802',
      '2 PLAC Villefictive', '2 ADDR 1 rue du Test', '2 NOTE a', '3 CONT b', '2 SOUR @S1@', '3 PAGE 4', '3 OBJE @O1@', '3 NOTE c',
      '1 EVEN', '2 TYPE Autre', '2 DATE FROM 3 MAR 1802 TO 4 MAR 1803', '1 NOTE d', '2 SOUR @S1@', '3 OBJE @O1@', '1 RESI', '2 DATE 1803',
      '0 @S1@ SOUR', '1 TITL t', '1 AUTH a', '1 PUBL p', '1 ABBR b', '1 OBJE @O1@',
      '0 @O1@ OBJE', '1 FILE actes/a%20b.jpg', '2 FORM image/jpeg', '3 MEDI OTHER', '4 PHRASE Acte', '2 TITL t')
    expect(result.unknownTags).toEqual([])
    expect(result.links.broken).toBe(0)
    expect(result.dates).toEqual({ total: 3, understood: 3, textOnly: 0, notUnderstood: [] })
  })
})

describe('dates', () => {
  it('sépare les dates non comprises des dates en toutes lettres', () => {
    const result = report('7.0', '0 @I1@ INDI', '1 BIRT', '2 DATE vers 1780', '1 DEAT', '2 DATE vers 1802', '1 BURI', '2 DATE', '3 PHRASE un dimanche', '1 CHR', '2 DATE')
    expect(result.dates).toEqual({
      total: 4, understood: 0, textOnly: 1,
      notUnderstood: [{ shape: 'mot 9999', count: 2, firstLine: 7 }, { shape: '(vide)', count: 1, firstLine: 14 }],
    })
  })
})

describe('liens', () => {
  it('compte les liens vers rien, vers un autre type ou mal écrits', () => {
    const result = report('7.0', '0 @I1@ INDI', '1 FAMC @F9@', '1 FAMS @I1@', '1 FAMS F1', '1 FAMC @VOID@', '1 _LIEN @I1@', '1 _LIEN @X@')
    expect(result.links).toEqual({ total: 6, broken: 4, oneSided: 0, duplicateIds: 0 })
  })

  it('compte les liens notés d’un seul côté et les identifiants en double', () => {
    const result = report('7.0', '0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '0 @I2@ INDI', '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@')
    expect(result.links).toMatchObject({ broken: 0, oneSided: 1, duplicateIds: 1 })
  })
})

describe('boucles', () => {
  it('signale une filiation en boucle, même notée d’un seul côté', () => {
    const result = report('7.0', '0 @I1@ INDI', '1 FAMC @F1@', '0 @I2@ INDI', '1 FAMC @F2@', '0 @F1@ FAM', '1 HUSB @I2@', '0 @F2@ FAM', '1 WIFE @I1@')
    expect(result.loops).toEqual({ count: 1, individuals: 2 })
  })
})

describe('médias', () => {
  const lines = ['0 @O1@ OBJE', '1 FILE actes/Zo%C3%A9.jpg', '1 FILE absent.jpg', '1 FILE https://exemple.test/a.jpg', '1 FILE file:///c/a.jpg']

  it('compare les fichiers cités à ceux de l’archive', () => {
    const archive = ['actes/Zoe\u0301.jpg', 'oublié.jpg']
    expect(reportOn(parse('7.0', ...lines), archive).media).toEqual({ records: 1, files: 4, external: 2, missing: 1, unused: 1 })
  })

  it('ne parle pas d’absents pour un .ged seul', () => {
    expect(report('7.0', ...lines).media).toEqual({ records: 1, files: 4, external: 2 })
  })
})

describe('bilan des lignes', () => {
  it('n’oublie aucune ligne, même dans un 5.5.1 très abîmé', () => {
    // Mélange reproductible de lignes valides, inconnues, mal placées et illisibles.
    const pool = [
      '0 @I1@ INDI', '0 @N1@ NOTE texte', '0 TRLR', '0 @O1@ OBJE', '1 FORM jpg', '1 FILE a.jpg', '1 FILE b.jpg', '1 TITL t',
      '1 OBJE', '2 FILE c.jpg', '2 FORM png', '2 TITL u', '1 SOUR texte', '2 TEXT a', '2 TEXT b', '2 CONT c', '2 CONC d', '2 DATA',
      '3 CONT', '1 NAME A, B /C/', '2 GIVN A, B', '2 SURN C, D', '2 ROMN x', '3 TYPE romaji', '1 RIN 1', '1 RFN a:b', '1 CHAR ANSI',
      '1 HEAD', '1 GEDC', '2 FORM X', '3 VERS 1', '4 _X y', '1 _EXT', '2 NOTE @N1@', '1 REPO', '1 ALIA Jean', 'cassé', '45 DUPLI x',
      '1 AGE CHILD', '2 AGE dix', '2 DATE INT 1802 (x)', '2 DATE ?', '2 PEDI autre', '1 INCONNU z', '0 INCONNU',
    ]
    let state = 7
    const pick = () => pool[(state = (state * 1103515245 + 12345) % 2 ** 31) % pool.length]!
    for (let round = 0; round < 300; round++) {
      const lines = Array.from({ length: 40 }, pick)
      expect(isBalanced(report('5.5.1', ...lines)), lines.join('\n')).toBe(true)
      expect(isBalanced(report('7.0', ...lines)), lines.join('\n')).toBe(true)
    }
  })
})
