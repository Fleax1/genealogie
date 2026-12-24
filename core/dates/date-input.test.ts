import { describe, expect, it } from 'vitest'
import { dateInputText, joinDateInput, readDateInput, splitDateInput, typeDate } from './date-input.ts'

describe('readDateInput', () => {
  it.each([
    ['1802', '1802'], ['12 mars 1802', '12 MAR 1802'], ['1er Août 1802', '1 AUG 1802'], ['  Mars  1802 ', 'MAR 1802'],
    ['le lundi 12 mars 1802', '12 MAR 1802'], ['en 1802', '1802'], ['12/03/1802', '12 MAR 1802'], ['3.1802', 'MAR 1802'], ['1802-03-12', '12 MAR 1802'],
    ['4 janv. 1750', '4 JAN 1750'], ['4 7bre 1750', '4 SEP 1750'], ['4 xbre 1750', '4 DEC 1750'],
    ['vers 1780', 'ABT 1780'], ['environ mars 1780', 'ABT MAR 1780'], ['avant le 3 mai 1820', 'BEF 3 MAY 1820'], ['après 1820', 'AFT 1820'],
    ['entre 1812 et 1820', 'BET 1812 AND 1820'], ['1812-1820', 'BET 1812 AND 1820'], ['de 1812 à 1820', 'FROM 1812 TO 1820'], ['du 1er mai 1812 au 3 juin 1812', 'FROM 1 MAY 1812 TO 3 JUN 1812'],
    ['depuis 1812', 'FROM 1812'], ['jusqu’en 1820', 'TO 1820'],
    ['14 brumaire an IX', 'FRENCH_R 14 BRUM 9'], ['14 brumaire an 9', 'FRENCH_R 14 BRUM 9'], ['14 Brumaire IX', 'FRENCH_R 14 BRUM 9'], ['an II', 'FRENCH_R 2'],
    ['3e jour complémentaire an X', 'FRENCH_R 3 COMP 10'], ['vers brumaire an IX', 'ABT FRENCH_R BRUM 9'],
    ['ABT 1780', 'ABT 1780'], ['bet 1812 and 1820', 'BET 1812 AND 1820'], ['12 MAR 1802', '12 MAR 1802'],
  ])('« %s » donne %s', (text, expected) => expect(readDateInput(text)).toBe(expected))

  it.each(['', 'à la Saint-Jean', '31 février 1802', '12/13/1802', '12/03/02', '02', 'mars 2', '14 brumaire an XV', '14 brumaire 1802', 'entre 1820 et 1812', 'vers', '1802 ou 1803', '12 1802'])(
    '« %s » n’est pas compris, et rien n’est deviné', (text) => expect(readDateInput(text)).toBeUndefined())

  it('relit tout ce que l’appli affiche', () => {
    const simple = [
      '1802', 'MAR 1802', '1 MAR 1802', '31 AUG 1802', 'JULIAN 4 OCT 1582', 'JULIAN 1500', 'FRENCH_R 9', 'FRENCH_R BRUM 9', 'FRENCH_R 1 VEND 1', 'FRENCH_R 5 COMP 7', 'FRENCH_R COMP 7',
      '44 BCE', '15 MAR 44 BCE', 'HEBREW 3 TSH 5600', 'HEBREW ADR 5603', 'HEBREW 2 ADS 5603',
    ]
    const dates = [
      ...simple, ...simple.flatMap((date) => ['ABT', 'EST', 'CAL', 'BEF', 'AFT', 'FROM', 'TO'].map((word) => `${word} ${date}`)),
      'BET 1 MAR 1802 AND 1810', 'FROM 1 MAR 1802 TO APR 1810', 'FROM APR 1802 TO 1810', 'BET FRENCH_R 1 VEND 1 AND FRENCH_R 9',
    ]
    for (const date of dates) expect([dateInputText(date), readDateInput(dateInputText(date))]).toEqual([dateInputText(date), date])
  })
  it('laisse en GEDCOM une date que le français rendrait ambiguë, ou qui n’est pas comprise', () => {
    expect(dateInputText('HEBREW 5600')).toBe('HEBREW 5600')
    expect(dateInputText('un jour de 1802')).toBe('un jour de 1802')
    expect(dateInputText('abt  1802')).toBe('vers 1802')
  })
})

describe('typeDate', () => {
  /** Valeur du champ après chaque touche. */
  const type = (keys: string, start = '') => [...keys].reduce((text, key) => typeDate(text, text + key), start)

  it('met les « / » dès que les chiffres ne peuvent plus être une année', () => {
    expect(type('1203')).toBe('1203')
    expect(type('12031')).toBe('12/03/1')
    expect(type('12031845')).toBe('12/03/1845')
    expect(typeDate('', '12031845')).toBe('12/03/1845')
  })
  it.each([
    ['vers 12031845', 'vers 12/03/1845'], ['avant le 01121845', 'avant le 01/12/1845'], ['entre 12031845 et 14041850', 'entre 12/03/1845 et 14/04/1850'],
    ['12/031845', '12/03/1845'], ['12/101845', '12/10/1845'],
  ])('« %s » devient « %s »', (keys, expected) => expect(type(keys)).toBe(expected))

  it.each([
    '1780', 'vers 1780', '12/03/1845', '3/1845', '12/1845', '12.03.1845', '1845-03-12', '1812-1820', '1812/1820', 'entre 1812 et 1820', '12 mars 1845', '12 mars 18450',
    '14 brumaire an 9', '45031845', '12131845', 'acte 12031',
  ])('laisse « %s » tel quel', (keys) => expect(type(keys)).toBe(keys))

  // Neuf chiffres collés d'un coup ne sont pas une date.
  it('laisse un numéro collé tel quel', () => expect(typeDate('', '120318455')).toBe('120318455'))

  it('ne gêne ni l’effacement ni une correction au milieu', () => {
    expect(typeDate('12/03/1845', '12/03/184')).toBe('12/03/184')
    expect(typeDate('12/03/1', '12/03/')).toBe('12/03/')
    expect(typeDate('12/03/1845', '1203/1845')).toBe('1203/1845')
    expect(typeDate('2031845', '12031845')).toBe('12031845')
    // Après avoir effacé jusqu'au mois, la frappe reprend normalement.
    expect(type('41846', '12/0')).toBe('12/04/1846')
  })
})

describe('splitDateInput et joinDateInput', () => {
  it.each([
    ['', 'exact', '', ''], ['1903', 'exact', '1903', ''], ['12 mars 1802', 'exact', '12 mars 1802', ''], ['vers 1903', 'about', '1903', ''],
    ['Environ mars 1780', 'about', 'mars 1780', ''], ['vers 1780 (estimé)', 'about', '1780 (estimé)', ''], ['avant le 3 mai 1820', 'before', '3 mai 1820', ''],
    ['après 1820', 'after', '1820', ''], ['entre 1812 et le 3 mai 1820', 'between', '1812', '3 mai 1820'], ['1812-1820', 'between', '1812', '1820'],
    ['du 1er mai 1812 au 3 juin 1812', 'period', '1er mai 1812', '3 juin 1812'], ['d’avril 1812 à 1820', 'period', 'avril 1812', '1820'],
    ['à partir de 1812', 'from', '1812', ''], ['depuis l’an IX', 'from', 'an IX', ''], ['jusqu’en 1820', 'to', '1820', ''],
  ])('« %s » est rangé sous %s', (text, precision, first, second) => expect(splitDateInput(text)).toEqual({ precision, first, second }))

  it.each(['à la Saint-Jean', 'avant la guerre', 'entre 1812 et'])('« %s » reste en entier dans le champ', (text) =>
    expect(splitDateInput(text)).toEqual({ precision: 'exact', first: text, second: '' }))

  // La liste ne sait pas la dire : elle ne prétend pas que la date est exacte.
  it('une date approchée restée en GEDCOM n’est rangée nulle part', () =>
    expect(splitDateInput('ABT HEBREW 5600')).toEqual({ precision: undefined, first: 'ABT HEBREW 5600', second: '' }))

  it('ne change jamais le sens d’une date affichée', () => {
    const simple = ['1802', '1 MAR 1802', 'APR 1802', 'JULIAN 4 OCT 1582', 'FRENCH_R 9', 'FRENCH_R BRUM 9', 'FRENCH_R 5 COMP 7', '15 MAR 44 BCE', 'HEBREW 3 TSH 5600']
    const dates = [
      ...simple, ...simple.flatMap((date) => ['ABT', 'EST', 'CAL', 'BEF', 'AFT', 'FROM', 'TO'].map((word) => `${word} ${date}`)),
      'BET 1 MAR 1802 AND 1810', 'FROM 1 MAR 1802 TO APR 1810', 'BET FRENCH_R 1 VEND 1 AND FRENCH_R 9', 'FROM FRENCH_R 8 TO FRENCH_R 9',
    ]
    for (const date of dates) {
      const parts = splitDateInput(dateInputText(date))
      expect([date, parts.precision === 'exact']).toEqual([date, simple.includes(date)])
      expect(readDateInput(joinDateInput(parts))).toBe(date)
    }
  })

  it('écrit la date choisie', () => {
    const join = (precision: Parameters<typeof joinDateInput>[0]['precision'], first: string, second = '') => joinDateInput({ precision, first, second })
    expect(join('about', '1903')).toBe('vers 1903')
    expect(join('before', '12/03/1845')).toBe('avant 12/03/1845')
    expect(join('between', '1812', '1820')).toBe('entre 1812 et 1820')
    expect(join('about', '1812', '1820')).toBe('vers 1812')
  })
  it('sans date, le choix de la liste n’écrit rien', () => expect(joinDateInput({ precision: 'between', first: ' ', second: '' })).toBe(''))
  it('ne devine pas la date qui manque', () => {
    expect(readDateInput(joinDateInput({ precision: 'between', first: '1812', second: '' }))).toBeUndefined()
    expect(readDateInput(joinDateInput({ precision: 'period', first: '', second: '1820' }))).toBeUndefined()
  })
  it('les mots écrits dans le champ l’emportent sur la liste', () => expect(joinDateInput({ precision: 'about', first: 'avant 1800', second: '' })).toBe('avant 1800'))
})
