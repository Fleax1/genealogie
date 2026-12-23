import { calendarSpan, gregorianToJdn, jdnToGregorian, monthNumber, type Calendar } from './calendars.ts'

/**
 * Marge des dates approchées, en années. Elle sert aux calculs seulement :
 * l'affichage garde toujours le texte d'origine.
 */
export const DATE_MARGIN_YEARS = { ABT: 5, EST: 5, CAL: 2 }

export type DateKind =
  | 'exact'
  | 'about'
  | 'estimated'
  | 'calculated'
  | 'before'
  | 'after'
  | 'between'
  | 'from'
  | 'to'
  | 'period'

export interface CalendarDate {
  calendar: Calendar
  /** Notation astronomique : 1 av. J.-C. vaut 0. */
  year: number
  month?: number
  day?: number
}

export interface ParsedDate {
  kind: DateKind
  /** Bornes en jours juliens, incluses. null : pas de borne connue de ce côté. */
  min: number | null
  max: number | null
  start: CalendarDate
  end?: CalendarDate
}

interface SimpleDate {
  date: CalendarDate
  first: number
  last: number
}

const CALENDARS: readonly string[] = ['GREGORIAN', 'JULIAN', 'FRENCH_R', 'HEBREW']

function parseSimple(words: readonly string[]): SimpleDate | null {
  const rest = [...words]
  let calendar: Calendar = 'GREGORIAN'
  if (CALENDARS.includes(rest[0] ?? '')) calendar = rest.shift() as Calendar
  const solar = calendar === 'GREGORIAN' || calendar === 'JULIAN'
  const beforeChrist = solar && rest.at(-1) === 'BCE'
  if (beforeChrist) rest.pop()

  const yearText = rest.pop() ?? ''
  if (!/^\d{1,4}$/.test(yearText) || Number(yearText) === 0) return null
  const year = beforeChrist ? 1 - Number(yearText) : Number(yearText)

  const date: CalendarDate = { calendar, year }
  if (rest.length > 0) {
    const month = monthNumber(calendar, rest.pop() ?? '')
    if (month === undefined) return null
    date.month = month
  }
  if (rest.length > 0) {
    const dayText = rest.pop() ?? ''
    if (!/^\d{1,2}$/.test(dayText)) return null
    date.day = Number(dayText)
  }
  if (rest.length > 0) return null

  const span = calendarSpan(calendar, year, date.month, date.day)
  return span && { date, first: span[0], last: span[1] }
}

/** Même jour, un nombre entier d'années plus tard ou plus tôt. */
export function shiftYears(jdn: number, years: number): number {
  const { year, month, day } = jdnToGregorian(jdn)
  const span = calendarSpan('GREGORIAN', year + years, month)
  return span ? Math.min(gregorianToJdn(year + years, month, day), span[1]) : jdn
}

const APPROXIMATIONS = { ABT: 'about', EST: 'estimated', CAL: 'calculated' } as const

/** Lit une date GEDCOM 7. Renvoie null si elle n'est pas comprise : le texte brut reste alors la seule donnée. */
export function parseDate(text: string): ParsedDate | null {
  const words = text.trim().toUpperCase().split(/\s+/)
  const [keyword = '', ...rest] = words

  const two = (separator: string, kind: DateKind): ParsedDate | null => {
    const index = rest.indexOf(separator)
    if (index < 0) return null
    const start = parseSimple(rest.slice(0, index))
    const end = parseSimple(rest.slice(index + 1))
    if (!start || !end || start.first > end.last) return null
    return { kind, min: start.first, max: end.last, start: start.date, end: end.date }
  }

  if (keyword === 'BET') return two('AND', 'between')
  if (keyword === 'FROM' && rest.includes('TO')) return two('TO', 'period')

  const known = ['ABT', 'EST', 'CAL', 'BEF', 'AFT', 'FROM', 'TO'].includes(keyword)
  const simple = parseSimple(known ? rest : words)
  if (!simple) return null
  const { date: start, first, last } = simple
  switch (keyword) {
    case 'ABT':
    case 'EST':
    case 'CAL': {
      const margin = DATE_MARGIN_YEARS[keyword]
      return {
        kind: APPROXIMATIONS[keyword],
        min: shiftYears(first, -margin),
        max: shiftYears(last, margin),
        start,
      }
    }
    case 'BEF':
      return { kind: 'before', min: null, max: last, start }
    case 'AFT':
      return { kind: 'after', min: first, max: null, start }
    case 'FROM':
      return { kind: 'from', min: first, max: null, start }
    case 'TO':
      return { kind: 'to', min: null, max: last, start }
    default:
      return { kind: 'exact', min: first, max: last, start }
  }
}

const DATE_WORDS =
  /^(FROM|TO|BET|AND|BEF|AFT|ABT|CAL|EST|INT|GREGORIAN|JULIAN|FRENCH_R|HEBREW|BCE|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|VEND|BRUM|FRIM|NIVO|PLUV|VENT|GERM|FLOR|PRAI|MESS|THER|FRUC|COMP)$/

/** Forme d'une date sans sa valeur : « 12 mars 1802 » donne « 99 mot 9999 ». */
export function dateShape(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word) => (DATE_WORDS.test(word) ? word : word.replace(/\p{L}[\p{L}\p{M}]*/gu, 'mot').replace(/\d/g, '9')))
    .join(' ')
}
