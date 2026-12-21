import { describe, expect, it } from 'vitest'
import { calendarSpan, gregorianToJdn, jdnToGregorian, julianToJdn } from './calendars.ts'

const UNIX_EPOCH = 2440588
const dayOf = (...date: Parameters<typeof calendarSpan>) => calendarSpan(...date)?.[0]

describe('jour julien', () => {
  it('suit les repères connus', () => {
    expect(gregorianToJdn(2000, 1, 1)).toBe(2451545)
    expect(julianToJdn(-4712, 1, 1)).toBe(0)
    // Passage au calendrier grégorien en France : le 9 décembre 1582 est suivi du 20.
    expect(gregorianToJdn(1582, 12, 20) - julianToJdn(1582, 12, 9)).toBe(1)
  })

  it('fait l’aller-retour, années négatives comprises', () => {
    for (let jdn = 0; jdn < 2_600_000; jdn += 97) {
      const { year, month, day } = jdnToGregorian(jdn)
      expect(gregorianToJdn(year, month, day)).toBe(jdn)
    }
  })
})

describe('calendrier républicain', () => {
  it.each([
    [1, 1, 1, 1792, 9, 22],
    [2, 11, 9, 1794, 7, 27], // chute de Robespierre
    [3, 13, 6, 1795, 9, 22], // an III sextile
    [4, 1, 1, 1795, 9, 23],
    [8, 2, 18, 1799, 11, 9], // coup d'État de Bonaparte
    [13, 3, 11, 1804, 12, 2], // sacre de Napoléon
    [14, 4, 10, 1805, 12, 31], // dernier jour civil
  ])('an %i, mois %i, jour %i', (year, month, day, gYear, gMonth, gDay) => {
    expect(dayOf('FRENCH_R', year, month, day)).toBe(gregorianToJdn(gYear, gMonth, gDay))
  })

  it('refuse un jour ou une année qui n’existe pas', () => {
    expect(calendarSpan('FRENCH_R', 4, 13, 6)).toBeNull()
    expect(calendarSpan('FRENCH_R', 2, 1, 31)).toBeNull()
    expect(calendarSpan('FRENCH_R', 15)).toBeNull()
    expect(calendarSpan('FRENCH_R', 0)).toBeNull()
  })
})

describe('calendrier hébraïque', () => {
  it('donne les mêmes dates que la bibliothèque Unicode', () => {
    const format = new Intl.DateTimeFormat('en-u-ca-hebrew', {
      year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
    })
    const months: Record<string, number> = {
      Tishri: 1, Heshvan: 2, Kislev: 3, Tevet: 4, Shevat: 5, 'Adar I': 6, Adar: 7, 'Adar II': 7,
      Nisan: 8, Iyar: 9, Sivan: 10, Tamuz: 11, Av: 12, Elul: 13,
    }
    for (let jdn = gregorianToJdn(1600, 1, 1); jdn < gregorianToJdn(2030, 1, 1); jdn += 23) {
      const parts = Object.fromEntries(
        format.formatToParts((jdn - UNIX_EPOCH) * 86_400_000).map(({ type, value }) => [type, value]),
      )
      const month = months[parts.month ?? '']
      expect(month, parts.month).toBeDefined()
      expect(dayOf('HEBREW', Number(parts.year), month, Number(parts.day))).toBe(jdn)
    }
  })
})
