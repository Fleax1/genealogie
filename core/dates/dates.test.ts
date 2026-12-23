import { describe, expect, it } from 'vitest'
import { gregorianToJdn, julianToJdn } from './calendars.ts'
import { DATE_MARGIN_YEARS, dateShape, parseDate } from './dates.ts'

const jdn = gregorianToJdn
const bounds = (text: string) => {
  const date = parseDate(text)
  return date && [date.kind, date.min, date.max]
}

describe('lecture des dates', () => {
  it.each([
    ['12 MAR 1802', 'exact', jdn(1802, 3, 12), jdn(1802, 3, 12)],
    ['MAR 1802', 'exact', jdn(1802, 3, 1), jdn(1802, 3, 31)],
    ['FEB 1804', 'exact', jdn(1804, 2, 1), jdn(1804, 2, 29)],
    ['1802', 'exact', jdn(1802, 1, 1), jdn(1802, 12, 31)],
    ['BEF 12 MAR 1802', 'before', null, jdn(1802, 3, 12)],
    ['BEF 1802', 'before', null, jdn(1802, 12, 31)],
    ['BET 1802 AND MAR 1805', 'between', jdn(1802, 1, 1), jdn(1805, 3, 31)],
    ['FROM 3 JAN 1802 TO 5 FEB 1803', 'period', jdn(1802, 1, 3), jdn(1803, 2, 5)],
    ['FROM 1802', 'from', jdn(1802, 1, 1), null],
    ['TO 1802', 'to', null, jdn(1802, 12, 31)],
    ['44 BCE', 'exact', jdn(-43, 1, 1), jdn(-43, 12, 31)],
    ['JULIAN 25 DEC 1500', 'exact', julianToJdn(1500, 12, 25), julianToJdn(1500, 12, 25)],
    ['FRENCH_R 18 BRUM 8', 'exact', jdn(1799, 11, 9), jdn(1799, 11, 9)],
    ['FRENCH_R BRUM 8', 'exact', jdn(1799, 10, 23), jdn(1799, 11, 21)],
    ['BET FRENCH_R 18 BRUM 8 AND 1801', 'between', jdn(1799, 11, 9), jdn(1801, 12, 31)],
  ])('%s', (text, kind, min, max) => {
    expect(bounds(text)).toEqual([kind, min, max])
  })

  it('fait de AFT une borne basse, sans fin et jamais exacte', () => {
    expect(bounds('AFT 1802')).toEqual(['after', jdn(1802, 1, 1), null])
    expect(bounds('AFT 12 MAR 1802')).toEqual(['after', jdn(1802, 3, 12), null])
  })

  it('donne aux dates approchées les marges décidées', () => {
    expect(DATE_MARGIN_YEARS).toEqual({ ABT: 5, EST: 5, CAL: 2 })
    expect(bounds('ABT 1780')).toEqual(['about', jdn(1775, 1, 1), jdn(1785, 12, 31)])
    expect(bounds('EST MAR 1780')).toEqual(['estimated', jdn(1775, 3, 1), jdn(1785, 3, 31)])
    expect(bounds('CAL 29 FEB 1780')).toEqual(['calculated', jdn(1778, 2, 28), jdn(1782, 2, 28)])
  })

  it('garde le calendrier d’origine', () => {
    expect(parseDate('FRENCH_R 13 COMP 3')).toBeNull()
    expect(parseDate('FRENCH_R 6 COMP 3')?.start).toEqual({ calendar: 'FRENCH_R', year: 3, month: 13, day: 6 })
  })

  it('accepte les minuscules et les espaces en trop', () => {
    expect(bounds(' abt  mar 1780 ')).toEqual(bounds('ABT MAR 1780'))
  })

  it.each([
    '', '12 mars 1802', '31 FEB 1802', '29 FEB 1803', '32 JAN 1802', '0 JAN 1802', '12 1802', 'MAR', '12 MAR',
    'BET 1805 AND 1802', 'BET 1802', 'ABT', 'vers 1780', '12/03/1802', '1802 ?', '0', 'FRENCH_R 1 JAN 3',
    'FRENCH_R 12 VEND 20', '1699/00', '_ROMAN 71', '5 5 JAN 1802', 'BEF ABT 1802', 'constructor',
  ])('ne devine pas « %s »', (text) => {
    expect(parseDate(text)).toBeNull()
  })
})

describe('forme d’une date', () => {
  it('cache chiffres et mots, et garde les mots-clés', () => {
    expect(dateShape('ABT 12 mars 1802')).toBe('ABT 99 mot 9999')
    expect(dateShape('12 MAR 1802 (chez Exemplaire)')).toBe('99 MAR 9999 (mot mot)')
    expect(dateShape("Noe\u0308l 1802")).toBe('mot 9999')
  })
})
