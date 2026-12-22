import { describe, expect, it } from 'vitest'
import { encode, parse, toLines } from '../../tests/support/gedcom.ts'
import { convertDate551 } from './dates551.ts'
import { parseGedcom } from './parse.ts'
import { writeGedcom } from './serialize.ts'
import { convertTo551, dateTo551 } from './to551.ts'

const convert = (...lines: string[]) => {
  const { records, losses } = convertTo551(parse('7.0', ...lines).records)
  return { lines: toLines(records.slice(1, -1)), head: toLines(records.slice(0, 1)), losses: Object.fromEntries(losses.map(({ label, count }) => [label, count])), records }
}
const person = (...lines: string[]) => convert('0 @I1@ INDI', ...lines).lines.slice(1).filter((line) => !/SUBM|Auteur/.test(line))

describe('dates en 5.5.1', () => {
  it.each([
    ['12 MAR 1802', undefined, '12 MAR 1802'],
    ['JULIAN 1 JAN 1700', undefined, '@#DJULIAN@ 1 JAN 1700'],
    ['BET FRENCH_R 1 VEND 3 AND FRENCH_R 4', undefined, 'BET @#DFRENCH R@ 1 VEND 3 AND @#DFRENCH R@ 4'],
    ['GREGORIAN 1802', undefined, '1802'],
    ['50 BCE', undefined, '50 B.C.'],
    ['1802', 'le jour de Pâques', 'INT 1802 (le jour de Pâques)'],
    ['', 'vers Noël', '(vers Noël)'],
    ['10 FEB 1700', '10 FEB 1699/00', '10 FEB 1699/00'],
  ])('« %s » avec « %s »', (payload, phrase, expected) => {
    expect(dateTo551(payload, phrase)).toEqual({ value: expected })
    // Relue, elle redonne la même date.
    expect(convertDate551(expected).payload ?? '').toBe(payload.replace('GREGORIAN ', ''))
  })
  it('met à part le texte d’une période, que INT n’admet pas', () => {
    expect(dateTo551('BET 1800 AND 1802', 'd’après son âge')).toEqual({ value: 'BET 1800 AND 1802', note: 'd’après son âge' })
  })
  it('garde une date non comprise entre parenthèses', () => {
    expect(dateTo551('vers 1820 ?')).toEqual({ value: '(vers 1820 ?)' })
  })
})

describe('conversion en 5.5.1', () => {
  it('écrit un en-tête complet, avec un auteur', () => {
    const { head, lines } = convert('0 @I1@ INDI')
    expect(head).toEqual(expect.arrayContaining(['2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', '1 SUBM @SUBM_1@']))
    expect(lines).toEqual(expect.arrayContaining(['0 @SUBM_1@ SUBM', '1 NAME Auteur non précisé']))
  })
  it('reprend l’auteur du fichier', () => {
    expect(convert('0 @U1@ SUBM', '1 NAME Alix').head.at(-1)).toBe('1 SUBM @U1@')
  })
  it('met les témoins d’un événement dans une note', () => {
    const { lines, losses } = convert('0 @I1@ INDI', '1 CHR', '2 DATE 1802', '2 ASSO @I2@', '3 ROLE GODP', '4 PHRASE parrain', '3 NOTE Décédé à cette date', '0 @I2@ INDI', '1 NAME Paul /Exemple/')
    expect(lines).toEqual(expect.arrayContaining(['1 CHR', '2 DATE 1802', '2 NOTE Parrain : Paul Exemple⏎Décédé à cette date']))
    expect(losses).toEqual({ 'Témoin, parrain ou proche cité dans un événement, écrit dans une note': 1 })
  })
  it('garde un lien entre deux personnes, avec son rôle', () => {
    expect(person('1 ASSO @I1@', '2 ROLE WITN')).toEqual(['1 ASSO @I1@', '2 RELA Témoin'])
  })
  it('donne son enregistrement à une note qui cite une source', () => {
    const { lines } = convert('0 @I1@ INDI', '1 NOTE Vu au registre', '2 SOUR @S1@', '3 PAGE 12', '0 @S1@ SOUR', '1 TITL Registre')
    expect(lines).toEqual(expect.arrayContaining(['1 NOTE @NOTE_1@', '0 @NOTE_1@ NOTE Vu au registre', '1 SOUR @S1@', '2 PAGE 12']))
  })
  it('remet les notes partagées et la mise en forme en texte simple', () => {
    const { lines, losses } = convert('0 @I1@ INDI', '1 SNOTE @N1@', '1 NOTE <p>Un <b>mot</b></p>', '2 MIME text/html', '2 LANG fr', '0 @N1@ SNOTE Partagée')
    expect(lines).toEqual(expect.arrayContaining(['1 NOTE @N1@', '1 NOTE Un mot', '0 @N1@ NOTE Partagée']))
    expect(losses).toEqual({ 'Langue d’un texte': 1, 'Mise en forme d’une note': 1 })
  })
  it('décrit une source sans fiche', () => {
    expect(person('1 BIRT', '2 SOUR @VOID@', '3 PAGE Livret de famille', '3 QUAY 2', '3 DATA', '4 TEXT Né le 3')).toEqual(['1 BIRT', '2 SOUR Livret de famille', '3 TEXT Né le 3', '3 QUAY 2'])
  })
  it('traduit une image et la titre dans une note', () => {
    const { lines, losses } = convert('0 @I1@ INDI', '1 OBJE @O1@', '2 TITL Au jardin', '2 CROP', '3 TOP 1', '0 @O1@ OBJE', '1 FILE images/mon%20chat.jpg', '2 FORM image/jpeg', '3 MEDI PHOTO')
    expect(lines).toEqual(expect.arrayContaining(['1 OBJE @O1@', '1 NOTE Image : Au jardin', '1 FILE images/mon chat.jpg', '2 FORM jpg', '3 TYPE photo']))
    expect(losses).toEqual({ 'Recadrage d’une image': 1, 'Titre d’image propre à une fiche, écrit dans une note': 1 })
  })
  it('traduit noms, sexes, âges, filiations et identifiants', () => {
    expect(person(
      '1 NAME Jean Paul /Exemple/', '2 TYPE OTHER', '3 PHRASE dit au village', '2 GIVN Jean', '2 GIVN Paul', '2 TRAN 존 /예/', '3 LANG ko-hang', '1 SEX X', '1 DEAT', '2 AGE 3y 2w 1d',
      '1 FAMC @VOID@', '1 EXID 123', '2 TYPE https://exemple.fr', '1 UID abc', '1 RESN CONFIDENTIAL, LOCKED', '1 _MINE oui',
    )).toEqual([
      '1 NAME Jean Paul /Exemple/', '2 TYPE dit au village', '2 GIVN Jean, Paul', '2 FONE 존 /예/', '3 TYPE hangul', '1 SEX U', '1 DEAT', '2 AGE 3y 15d',
      '1 REFN 123', '2 TYPE https://exemple.fr', '1 _UID abc', '1 RESN confidential', '1 _MINE oui',
    ])
  })
  it('écrit en note ce qui n’a pas eu lieu, une heure et le texte d’une résidence', () => {
    expect(person('1 NO MARR', '2 DATE TO 1850', '1 RESI Chez sa tante', '2 DATE 1802', '3 TIME 12:00')).toEqual([
      '1 RESI', '2 DATE 1802', '2 NOTE Chez sa tante', '2 NOTE Heure : 12:00', '1 NOTE N’a pas eu lieu : Mariage⏎TO 1850',
    ])
  })
  it('ne change pas les fiches de départ', () => {
    const { records } = parse('7.0', '0 @I1@ INDI', '1 SEX X', '1 NOTE a', '2 LANG fr')
    const before = JSON.stringify(records)
    convertTo551(records)
    expect(JSON.stringify(records)).toBe(before)
  })
  it('se relit sans perdre une date, un nom ni un lien', () => {
    const source = ['0 @I1@ INDI', '1 NAME Jean /Exemple/', '1 BIRT', '2 DATE JULIAN 1 JAN 1700', '2 PLAC Ville, , Pays', '2 SOUR @S1@', '3 PAGE 4', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I1@', '1 MARR', '2 HUSB', '3 AGE 20y', '0 @S1@ SOUR', '1 TITL Registre']
    const text = [...writeGedcom(convert(...source).records, '5.5.1')].join('')
    expect(toLines(parseGedcom(encode(text)).records.slice(1, 4))).toEqual(source)
  })
})
