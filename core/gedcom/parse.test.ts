import { describe, expect, it } from 'vitest'
import { encode, gedcom, parse, recordLines } from '../../tests/support/gedcom.ts'
import { GedcomError } from './model.ts'
import { parseGedcom } from './parse.ts'

describe('lecture des lignes', () => {
  it('lit l’en-tête', () => {
    const text = '0 HEAD\n1 GEDC\n2 VERS 7.0\n1 SOUR LOGICIEL\n2 VERS 2017\n0 TRLR'
    expect(parseGedcom(encode(text))).toMatchObject({
      version: '7.0', encoding: 'UTF-8', source: { id: 'LOGICIEL', version: '2017' }, warnings: [], lineTotal: 6,
    })
  })

  it.each([['CRLF', '\r\n'], ['CR', '\r'], ['LF', '\n']])('accepte les fins de ligne %s', (_, eol) => {
    const { records } = parseGedcom(encode(gedcom('7.0', '0 @I1@ INDI', '1 SEX F').replaceAll('\n', eol)))
    expect(records[1]).toMatchObject({ tag: 'INDI', xref: '@I1@', line: 5, children: [{ tag: 'SEX', payload: 'F', line: 6 }] })
  })

  it('réunit les lignes de suite en gardant les espaces et les lignes vides', () => {
    expect(recordLines('7.0', '0 @N1@ SNOTE un', '1 CONT   deux ', '1 CONT', '1 CONT quatre')).toEqual([
      '0 @N1@ SNOTE un⏎  deux ⏎⏎quatre',
    ])
    expect(recordLines('5.5.1', '0 @N1@ NOTE un mot cou', '1 CONC pé, puis', '1 CONC  un autre')).toEqual([
      '0 @N1@ SNOTE un mot coupé, puis un autre',
    ])
  })

  it('décode les arobases selon la version', () => {
    const lines = ['0 @N1@ SNOTE @@moi et a@@b', '1 CONT @@toi']
    expect(recordLines('7.0', ...lines)).toEqual(['0 @N1@ SNOTE @moi et a@@b⏎@toi'])
    expect(recordLines('5.5.1', ...lines)).toEqual(['0 @N1@ SNOTE @moi et a@b⏎@toi'])
  })

  it('distingue un pointeur d’un texte', () => {
    const { records } = parse('7.0', '0 @I1@ INDI', '1 FAMC @F1@', '1 NOTE @@F1@')
    expect(records[1]?.children).toMatchObject([{ pointer: '@F1@' }, { payload: '@F1@' }])
    expect(records[1]?.children[0]).not.toHaveProperty('payload')
  })

  it('conserve les lignes illisibles, dont une note coupée par un retour à la ligne', () => {
    const dataset = parse('5.5.1', '0 @I1@ INDI', '1 NOTE début', 'suite sans niveau', '18 PERSONNE inventée', '1 SEX M', '', '  ')
    expect(dataset.unreadable).toEqual([
      { line: 7, text: 'suite sans niveau' },
      { line: 8, text: '18 PERSONNE inventée' },
    ])
    expect(dataset.records[1]?.children.map(({ tag }) => tag)).toEqual(['NOTE', 'SEX'])
    expect(dataset.lineTotal).toBe(10)
  })

  it('rattache un tag connu dont le niveau saute', () => {
    expect(recordLines('5.5.1', '0 @I1@ INDI', '1 BIRT', '3 PLAC Villefictive')).toEqual([
      '0 @I1@ INDI', '1 BIRT', '2 PLAC Villefictive',
    ])
  })

  it('accepte les retraits du 5.5.1', () => {
    expect(recordLines('5.5.1', '0 @I1@ INDI', '   1 SEX F')).toEqual(['0 @I1@ INDI', '1 SEX F'])
  })
})

describe('versions', () => {
  it.each(['7.0', '7.0.18', '5.5.1', '5.5', '5.5.5'])('lit %s sans avertir', (version) => {
    expect(parse(version).warnings).toEqual([])
  })

  it('avertit pour une version 7 inconnue, sans la refuser', () => {
    const dataset = parse('7.4', '0 @I1@ INDI')
    expect(dataset.warnings).toEqual([expect.stringContaining('Version 7 inconnue')])
    expect(dataset.records).toHaveLength(3)
  })

  it('refuse une version majeure plus récente', () => {
    expect(() => parse('8.0')).toThrow(/plus récente/)
  })

  it('lit un fichier sans version comme du 5.5.1', () => {
    expect(parseGedcom(encode('0 HEAD\n0 TRLR')).warnings).toEqual([expect.stringContaining('5.5.1')])
  })
})

describe('fichiers refusés ou incomplets', () => {
  it.each(['', 'bonjour', '<html></html>', '0 @I1@ INDI\n0 TRLR', 'texte\n0 HEAD\n0 TRLR'])(
    'refuse ce qui n’est pas un GEDCOM : « %s »',
    (text) => expect(() => parseGedcom(encode(text))).toThrow(GedcomError),
  )

  it('signale un fichier coupé', () => {
    const text = gedcom('7.0', '0 @I1@ INDI').replace('0 TRLR\n', '')
    expect(parseGedcom(encode(text)).warnings).toEqual([expect.stringContaining('TRLR')])
  })
})
