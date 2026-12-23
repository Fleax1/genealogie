import { describe, expect, it } from 'vitest'
import { formatAge, formatDate, splitDate } from './date-format.ts'

describe('formatDate', () => {
  it.each([
    ['12 MAR 1802', '12 mars 1802'],
    ['1 AUG 1802', '1er août 1802'],
    ['MAR 1802', 'mars 1802'],
    ['1802', '1802'],
    ['ABT 1780', 'vers 1780'],
    ['ABT 12 MAR 1780', 'vers le 12 mars 1780'],
    ['EST 1780', 'vers 1780 (estimé)'],
    ['CAL 1780', 'vers 1780 (calculé)'],
    ['BEF 1780', 'avant 1780'],
    ['BEF 3 APR 1780', 'avant le 3 avril 1780'],
    ['AFT 1780', 'après 1780'],
    ['BET 1780 AND 1785', 'entre 1780 et 1785'],
    ['BET 3 APR 1780 AND 1785', 'entre le 3 avril 1780 et 1785'],
    ['FROM 1780 TO 1785', 'de 1780 à 1785'],
    ['FROM APR 1780 TO MAY 1785', 'd’avril 1780 à mai 1785'],
    ['FROM 1 APR 1780 TO 2 MAY 1785', 'du 1er avril 1780 au 2 mai 1785'],
    ['FROM 1780', 'à partir de 1780'],
    ['FROM 1 APR 1780', 'à partir du 1er avril 1780'],
    ['TO 1780', 'jusqu’en 1780'],
    ['TO APR 1780', 'jusqu’en avril 1780'],
    ['TO 1 APR 1780', 'jusqu’au 1er avril 1780'],
    ['44 BCE', '44 av. J.-C.'],
    ['JULIAN 12 MAR 1702', '12 mars 1702 (calendrier julien)'],
    ['FRENCH_R 1 VEND 1', '1er vendémiaire an I (22 septembre 1792)'],
    ['FRENCH_R VENT 9', 'ventôse an IX (1801)'],
    ['ABT FRENCH_R 9', 'vers an IX (1800)'],
    ['FRENCH_R 2 COMP 7', '2e jour complémentaire an VII (18 septembre 1799)'],
    ['HEBREW 1 TSH 5600', '1er tichri 5600 (9 septembre 1839)'],
  ])('« %s » se lit « %s »', (raw, expected) => {
    expect(formatDate(raw)).toBe(expected)
  })

  it('garde tel quel un texte non compris', () => {
    expect(formatDate('vers la moisson')).toBe('vers la moisson')
  })
})

describe('formatAge', () => {
  it.each([
    ['38y', '38 ans'], ['1y 2m', '1 an 2 mois'], ['3w 4d', '3 semaines 4 jours'], ['> 60y', 'plus de 60 ans'], ['< 1y', 'moins de 1 an'],
    ['majeur', 'majeur'],
  ])('« %s » se lit « %s »', (raw, expected) => {
    expect(formatAge(raw)).toBe(expected)
  })
})

describe('splitDate', () => {
  it.each([
    ['23 OCT 1926', { year: '1926', text: '23 octobre', isSplit: true }],
    ['OCT 1926', { year: '1926', text: 'octobre', isSplit: true }],
    ['1926', { year: '1926', text: '', isSplit: true }],
    ['ABT 1810', { year: 'v. 1810', text: 'vers 1810' }],
    ['BEF 3 APR 1780', { year: 'av. 1780', text: 'avant le 3 avril 1780' }],
    ['AFT 1820', { year: 'ap. 1820', text: 'après 1820' }],
    ['BET 1780 AND 1785', { text: 'entre 1780 et 1785' }],
    ['FROM 1780', { text: 'à partir de 1780' }],
    ['FRENCH_R 1 VEND 1', { year: '1792', text: '1er vendémiaire an I (22 septembre 1792)' }],
    ['FRENCH_R 11', { text: 'an XI (1802)' }],
    ['un jour', { text: 'un jour' }],
  ])('%s', (raw, expected) => {
    expect(splitDate(raw)).toEqual(expected)
  })
})
