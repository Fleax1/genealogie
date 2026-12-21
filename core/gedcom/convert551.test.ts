import { describe, expect, it } from 'vitest'
import { parse, recordLines, toLines } from '../../tests/support/gedcom.ts'
import { convertDate551 } from './dates551.ts'

const convert = (...lines: string[]) => recordLines('5.5.1', ...lines)
const individual = (...lines: string[]) => convert('0 @I1@ INDI', ...lines).slice(1)

describe('conversion 5.5.1 vers 7', () => {
  it('ne touche pas à un fichier déjà en version 7', () => {
    const lines = ['0 @I1@ INDI', '1 RIN 12', '1 SEX M', '1 NOTE @N1@', '1 BIRT', '2 DATE (vers Noël)']
    expect(recordLines('7.0', ...lines)).toEqual(lines)
  })

  it('absorbe l’encodage et la forme de l’en-tête, et compte leurs lignes', () => {
    const dataset = parse('5.5.1', '1 CHAR UTF-8', '2 VERS 1')
    expect(toLines(dataset.records)).toEqual(['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SOUR ARBRE_FICTIF', '0 TRLR'])
    expect(dataset.absorbedLines).toBe(2)
    expect(dataset.version).toBe('5.5.1')
  })

  it('distingue note partagée et note en texte', () => {
    expect(convert('0 @I1@ INDI', '1 NOTE @N1@', '1 NOTE texte', '0 @N1@ NOTE partagée')).toEqual([
      '0 @I1@ INDI', '1 SNOTE @N1@', '1 NOTE texte', '0 @N1@ SNOTE partagée',
    ])
  })

  it('crée un média pour une image citée sur place', () => {
    expect(convert('0 @I1@ INDI', '1 OBJE', '2 FILE d:\\Actes 1\\n°1.jpg', '3 FORM jpg', '4 MEDI photo', '2 TITL Acte')).toEqual([
      '0 @I1@ INDI', '1 OBJE @OBJE_1@',
      '0 @OBJE_1@ OBJE', '1 FILE file:///d:/Actes%201/n%C2%B01.jpg', '2 FORM image/jpeg', '3 MEDI PHOTO', '2 TITL Acte',
    ])
  })

  it('lit aussi la forme 5.5, où FORM est à côté de FILE', () => {
    expect(convert('0 @OBJE_1@ OBJE', '1 FORM png', '1 FILE a.png', '1 FILE b.png', '0 @I1@ INDI', '1 OBJE', '2 FILE c.pdf', '2 FORM pdf')).toEqual([
      '0 @OBJE_1@ OBJE', '1 FILE a.png', '2 FORM image/png', '1 FILE b.png', '2 FORM image/png',
      '0 @I1@ INDI', '1 OBJE @OBJE_2@', '0 @OBJE_2@ OBJE', '1 FILE c.pdf', '2 FORM application/pdf',
    ])
  })

  it('crée une source pour une source en texte, image comprise', () => {
    expect(convert('0 @I1@ INDI', '1 DEAT', '2 SOUR Lettre', '3 TEXT un', '3 TEXT deux', '3 QUAY 2', '3 OBJE', '4 FILE a.jpg')).toEqual([
      '0 @I1@ INDI', '1 DEAT', '2 SOUR @SOUR_1@', '3 QUAY 2', '3 OBJE @OBJE_1@', '3 DATA', '4 TEXT deux',
      '0 @SOUR_1@ SOUR', '1 TITL Lettre', '1 TEXT un', '0 @OBJE_1@ OBJE', '1 FILE a.jpg',
    ])
  })

  it('remplace les identifiants, les rôles et les translittérations', () => {
    expect(individual('1 RIN 98', '1 RFN Registre:54', '1 ASSO @I2@', '2 RELA Parrain', '1 ASSO @I3@', '2 RELA oncle')).toEqual([
      '1 EXID 98', '2 TYPE https://gedcom.io/terms/v7/RIN#ARBRE_FICTIF',
      '1 EXID 54', '2 TYPE https://gedcom.io/terms/v7/RFN#Registre',
      '1 ASSO @I2@', '2 ROLE GODP', '3 PHRASE Parrain', '1 ASSO @I3@', '2 ROLE OTHER', '3 PHRASE oncle',
    ])
    expect(individual('1 NAME /橘/', '2 ROMN /Tachibana/', '3 TYPE romaji')).toEqual([
      '1 NAME /橘/', '2 TRAN /Tachibana/', '3 LANG ja-Latn',
    ])
  })

  it('normalise les listes fermées et garde le texte d’origine', () => {
    expect(individual('1 SEX Male', '1 FAMC @F1@', '2 PEDI birth', '1 FAMC @F2@', '2 PEDI reconnu', '1 NAME A /B/', '2 TYPE birth')).toEqual([
      '1 SEX M', '1 FAMC @F1@', '2 PEDI BIRTH', '1 FAMC @F2@', '2 PEDI OTHER', '3 PHRASE reconnu', '1 NAME A /B/', '2 TYPE BIRTH',
    ])
    const { records } = parse('5.5.1', '0 @I1@ INDI', '1 SEX Homme')
    expect(records[1]?.children[0]).toMatchObject({ payload: 'U', original: 'SEX Homme' })
  })

  it('fait d’un ALIA en texte un autre nom', () => {
    expect(individual('1 ALIA Jean /Fictif/', '1 ALIA @I2@')).toEqual(['1 NAME Jean /Fictif/', '2 TYPE AKA', '1 ALIA @I2@'])
  })

  it('sépare les noms à variantes et réunit les prénoms', () => {
    expect(individual('1 NAME Jean Paul /Fictif/', '2 GIVN Jean, Paul', '2 SURN Fictif, Fictive')).toEqual([
      '1 NAME Jean Paul /Fictif/', '2 GIVN Jean Paul', '2 SURN Fictif', '2 SURN Fictive',
    ])
  })

  it('convertit les âges', () => {
    expect(individual('1 DEAT', '2 AGE CHILD', '1 DEAT', '2 AGE <5y', '1 DEAT', '2 AGE cinq ans')).toEqual([
      '1 DEAT', '2 AGE < 8y', '3 PHRASE CHILD', '1 DEAT', '2 AGE < 5y', '1 DEAT', '2 AGE', '3 PHRASE cinq ans',
    ])
  })

  it('laisse intact le contenu d’une extension', () => {
    expect(individual('1 _PERSO', '2 SOUR texte', '2 DATE @#DJULIAN@ 1500')).toEqual([
      '1 _PERSO', '2 SOUR texte', '2 DATE @#DJULIAN@ 1500',
    ])
  })
})

describe('dates 5.5.1', () => {
  it.each([
    ['12 MAR 1802', { payload: '12 MAR 1802' }],
    ['@#DFRENCH R@ 18 BRUM 8', { payload: 'FRENCH_R 18 BRUM 8' }],
    ['BET @#DFRENCH R@ 1 VEND 3 AND @#DGREGORIAN@ 1800', { payload: 'BET FRENCH_R 1 VEND 3 AND GREGORIAN 1800' }],
    ['@#DJULIAN@ 44 B.C.', { payload: 'JULIAN 44 BCE' }],
    ['30 JAN 1648/9', { payload: '30 JAN 1649', phrase: '30 JAN 1648/9' }],
    ['15 APR 1699/00', { payload: '15 APR 1700', phrase: '15 APR 1699/00' }],
    ['BET 1900 AND 1880', { payload: 'BET 1880 AND 1900' }],
    ['INT 1802 (an dix)', { payload: '1802', phrase: 'an dix' }],
    ['(à la Saint-Jean)', { phrase: 'à la Saint-Jean' }],
    ['from 1904 to 1915', { payload: 'FROM 1904 TO 1915' }],
  ])('%s', (text, expected) => {
    expect(convertDate551(text)).toEqual(expected)
  })

  it.each(['vers 1780', '12/03/1802', '1903/05', '12 mars 1802', '@#DROMAN@ 71'])(
    'garde tel quel « %s », non compris',
    (text) => expect(convertDate551(text)).toEqual({ payload: text }),
  )
})
