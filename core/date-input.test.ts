import { describe, expect, it } from 'vitest'
import { dateInputText, readDateInput } from './date-input.ts'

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
