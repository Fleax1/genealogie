/**
 * Conversions entre calendriers. Le pivot est le jour julien (JDN), un entier
 * par jour, qui permet de comparer des dates de calendriers différents.
 * Les années avant notre ère sont en notation astronomique : 1 av. J.-C. = 0.
 */

export type Calendar = 'GREGORIAN' | 'JULIAN' | 'FRENCH_R' | 'HEBREW'

const floor = Math.floor

export function gregorianToJdn(year: number, month: number, day: number): number {
  const a = floor((14 - month) / 12)
  const y = year + 4800 - a
  const m = month + 12 * a - 3
  return (
    day + floor((153 * m + 2) / 5) + 365 * y + floor(y / 4) - floor(y / 100) + floor(y / 400) - 32045
  )
}

export function julianToJdn(year: number, month: number, day: number): number {
  const a = floor((14 - month) / 12)
  const y = year + 4800 - a
  const m = month + 12 * a - 3
  return day + floor((153 * m + 2) / 5) + 365 * y + floor(y / 4) - 32083
}

export function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const z = jdn - 1721120 // jours depuis le 1er mars de l'an 0
  const era = floor(z / 146097)
  const doe = z - era * 146097
  const yoe = floor((doe - floor(doe / 1460) + floor(doe / 36524) - floor(doe / 146096)) / 365)
  const doy = doe - (365 * yoe + floor(yoe / 4) - floor(yoe / 100))
  const mp = floor((5 * doy + 2) / 153)
  const month = mp < 10 ? mp + 3 : mp - 9
  return {
    year: yoe + era * 400 + (month <= 2 ? 1 : 0),
    month,
    day: doy - floor((153 * mp + 2) / 5) + 1,
  }
}

const MONTHS: Record<Calendar, readonly string[]> = {
  GREGORIAN: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
  JULIAN: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
  FRENCH_R: [
    'VEND', 'BRUM', 'FRIM', 'NIVO', 'PLUV', 'VENT', 'GERM', 'FLOR', 'PRAI', 'MESS', 'THER', 'FRUC', 'COMP',
  ],
  HEBREW: ['TSH', 'CSH', 'KSL', 'TVT', 'SHV', 'ADR', 'ADS', 'NSN', 'IYR', 'SVN', 'TMZ', 'AAV', 'ELL'],
}

/** Rang du mois (à partir de 1), ou undefined si le tag n'existe pas dans ce calendrier. */
export function monthNumber(calendar: Calendar, tag: string): number | undefined {
  const index = MONTHS[calendar].indexOf(tag)
  return index < 0 ? undefined : index + 1
}

/** Tag du mois, à partir de 1, ou undefined s'il n'existe pas. */
export const monthTag = (calendar: Calendar, rank: number): string | undefined => MONTHS[calendar][rank - 1]

// Le calendrier républicain civil s'arrête le 10 nivôse an XIV.
const FRENCH_LAST_YEAR = 14
const FRENCH_LEAP_YEARS = [3, 7, 11]

function frenchYearStart(year: number): number {
  return (
    gregorianToJdn(1792, 9, 22) +
    365 * (year - 1) +
    FRENCH_LEAP_YEARS.filter((leap) => leap < year).length
  )
}

const isHebrewLeap = (year: number) => (7 * year + 1) % 19 < 7

function hebrewElapsedDays(year: number): number {
  const months = floor((235 * year - 234) / 19)
  const parts = 12084 + 13753 * months
  const day = 29 * months + floor(parts / 25920)
  return (3 * (day + 1)) % 7 < 3 ? day + 1 : day
}

function hebrewYearStart(year: number): number {
  const current = hebrewElapsedDays(year)
  let delay = 0
  if (hebrewElapsedDays(year + 1) - current === 356) delay = 2
  else if (current - hebrewElapsedDays(year - 1) === 382) delay = 1
  return 347998 + current + delay
}

function hebrewMonthLengths(year: number): number[] {
  const length = hebrewYearStart(year + 1) - hebrewYearStart(year)
  const cheshvan = length % 10 === 5 ? 30 : 29
  const kislev = length % 10 === 3 ? 29 : 30
  return [30, cheshvan, kislev, 29, 30, isHebrewLeap(year) ? 30 : 0, 29, 30, 29, 30, 29, 30, 29]
}

/** Premier et dernier jour d'une année, d'un mois ou d'un jour. null si la date n'existe pas. */
export function calendarSpan(
  calendar: Calendar,
  year: number,
  month?: number,
  day?: number,
): [first: number, last: number] | null {
  let first: number
  let last: number
  if (calendar === 'GREGORIAN' || calendar === 'JULIAN') {
    const toJdn = calendar === 'GREGORIAN' ? gregorianToJdn : julianToJdn
    first = toJdn(year, month ?? 1, 1)
    last = (month === undefined || month === 12 ? toJdn(year + 1, 1, 1) : toJdn(year, month + 1, 1)) - 1
  } else if (calendar === 'FRENCH_R') {
    if (year < 1 || year > FRENCH_LAST_YEAR) return null
    const start = frenchYearStart(year)
    const end = frenchYearStart(year + 1) - 1
    first = month === undefined ? start : start + 30 * (month - 1)
    last = month === undefined || month === 13 ? end : first + 29
  } else {
    if (year < 1) return null
    first = hebrewYearStart(year)
    last = hebrewYearStart(year + 1) - 1
    if (month !== undefined) {
      const lengths = hebrewMonthLengths(year)
      // Dans une année commune, « ADR » désigne le seul mois d'Adar, noté ADS par la norme.
      const index = month === 6 && !isHebrewLeap(year) ? 6 : month - 1
      for (const length of lengths.slice(0, index)) first += length
      last = first + (lengths[index] ?? 0) - 1
    }
  }
  if (day === undefined) return [first, last]
  const date = first + day - 1
  return day >= 1 && date <= last ? [date, date] : null
}
