import { monthTag, type Calendar } from './calendars.ts'
import { formatDate, MONTHS, REPUBLICAN_YEARS } from './date-format.ts'
import { parseDate } from './dates.ts'

/** Saisie d'une date en français. L'affichage inverse est dans core/dates/date-format.ts. */

const normalize = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('’', '\'').replace(/\s+/g, ' ').trim()

/** Abréviations courantes, celles des registres anciens comprises : 7bre est septembre, pas juillet. */
const SHORT_MONTHS: Record<string, number> = {
  janv: 1, jan: 1, fevr: 2, fev: 2, avr: 4, juil: 7, juill: 7, sept: 9, sep: 9, '7bre': 9, oct: 10, '8bre': 10, nov: 11, '9bre': 11, dec: 12,
  '10bre': 12, xbre: 12,
}
const MONTH_NAMES = new Map<string, readonly [Calendar, number]>([
  ...Object.entries(SHORT_MONTHS).map(([name, rank]) => [name, ['GREGORIAN', rank]] as const),
  ...(['HEBREW', 'FRENCH_R', 'GREGORIAN'] as const).flatMap((calendar) =>
    MONTHS[calendar].map((name, index) => [normalize(name), [calendar, index + 1]] as const)),
  ['jours complementaires', ['FRENCH_R', 13]],
  ['jour complementaire', ['FRENCH_R', 13]],
])
const WEEKDAY = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) /
/** En dessous, « 02 » voudrait sans doute dire 1902 ou 1802 : rien n'est deviné. */
const MIN_YEAR = 100

function republicanYear(text: string): number | undefined {
  const rank = REPUBLICAN_YEARS.indexOf(text.toUpperCase())
  if (rank >= 0) return rank + 1
  return /^\d{1,2}$/.test(text) ? Number(text) : undefined
}

function solar(year: string, month?: string | number, day?: string | number): string | undefined {
  if (Number(year) < MIN_YEAR) return undefined
  const tag = month === undefined ? undefined : monthTag('GREGORIAN', Number(month))
  if (month !== undefined && tag === undefined) return undefined
  return [day === undefined ? undefined : Number(day), tag, Number(year)].filter((part) => part !== undefined).join(' ')
}

/** Une seule date, sans mot autour : « 12 mars 1802 », « 12/03/1802 », « brumaire an IX ». */
function readSimple(input: string): string | undefined {
  const isJulian = input.includes('(calendrier julien)')
  const text = input.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(le|en) /, '').replace(WEEKDAY, '')
  const found = readPlain(text)
  return found !== undefined && isJulian ? `JULIAN ${found}` : found
}

function readPlain(text: string): string | undefined {
  const numbers = /^(?:(\d{1,2})[/.-])?(\d{1,2})[/.-](\d{3,4})$/.exec(text)
  if (numbers) return solar(numbers[3]!, numbers[2], numbers[1])
  const iso = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(text)
  if (iso) return solar(iso[1]!, iso[2], iso[3])
  const ancient = /^(.*?)(\d{1,4}) av(?:ant)?\.? ?j\.?-?c\.?$/.exec(text)
  if (ancient) {
    const before = ancient[1]!.trim()
    const date = before === '' ? '' : readPlain(`${before} 1000`)
    return date === undefined ? undefined : `${date.replace(/1000$/, '')}${Number(ancient[2])} BCE`
  }

  const [, dayText, rest = ''] = /^(?:(\d{1,2})(?:er|e|eme)? )?(.+)$/.exec(text) ?? []
  const day = dayText === undefined ? [] : [Number(dayText)]
  const republican = /^(?:(.+?) )?(?:de )?(?:l')?an ([ivx]+|\d{1,2})$/.exec(rest) ?? /^(.+) ([ivx]+)$/.exec(rest)
  if (republican) {
    const [, name, yearText = ''] = republican
    const year = republicanYear(yearText)
    const month = name === undefined ? undefined : MONTH_NAMES.get(name)
    if (year !== undefined && (name === undefined ? day.length === 0 : month?.[0] === 'FRENCH_R')) {
      return ['FRENCH_R', ...day, ...(month ? [monthTag('FRENCH_R', month[1])] : []), year].join(' ')
    }
  }
  const [, name, year = ''] = /^(?:(.+?)\.? )?(\d{3,4})$/.exec(rest) ?? []
  if (year === '') return undefined
  if (name === undefined) return day.length === 0 ? solar(year) : undefined
  const month = MONTH_NAMES.get(name)
  if (!month) return undefined
  const [calendar, rank] = month
  if (calendar === 'GREGORIAN') return solar(year, rank, day[0])
  return calendar === 'HEBREW' ? ['HEBREW', ...day, monthTag('HEBREW', rank), Number(year)].join(' ') : undefined
}

function readWords(text: string): string | undefined {
  const one = (keyword: string, date: string) => {
    const found = readSimple(date)
    return found === undefined ? undefined : `${keyword}${found}`
  }
  const two = (first: string, last: string, write: (start: string, end: string) => string) => {
    const [start, end] = [readSimple(first), readSimple(last)]
    return start !== undefined && end !== undefined ? write(start, end) : undefined
  }
  const about = /^(vers|environ|env\.?|circa|ca\.?|estime|calcule) (?:l'an )?(.+)$/.exec(text)
  if (about) {
    const isEstimate = about[1] === 'estime' || text.endsWith('(estime)')
    const isCalculation = about[1] === 'calcule' || text.endsWith('(calcule)')
    return one(isEstimate ? 'EST ' : isCalculation ? 'CAL ' : 'ABT ', about[2]!)
  }
  const bound = /^(avant|apres) (.+)$/.exec(text)
  // « 44 avant J.-C. » n'est pas une borne : il ne commence pas par ce mot.
  if (bound) return one(bound[1] === 'avant' ? 'BEF ' : 'AFT ', bound[2]!)
  const between = /^entre (.+) et (.+)$/.exec(text) ?? /^(\d{4}) ?[-–/] ?(\d{4})$/.exec(text)
  if (between) return two(between[1]!, between[2]!, (start, end) => `BET ${start} AND ${end}`)
  const from = /^(?:a partir (?:de |du |d')|depuis )(.+)$/.exec(text)
  if (from) return one('FROM ', from[1]!)
  const to = /^jusqu'(?:a |au |en )(.+)$/.exec(text)
  if (to) return one('TO ', to[1]!)
  const period = /^(?:de |du |d')(.+) (?:a|au|en) (.+)$/.exec(text)
  if (period) return two(period[1]!, period[2]!, (start, end) => `FROM ${start} TO ${end}`)
  return readSimple(text)
}

/** Date GEDCOM 7 d'un texte en français, ou d'une date GEDCOM. undefined si elle n'est pas comprise ou n'existe pas. */
export function readDateInput(input: string): string | undefined {
  const words = readWords(normalize(input))
  if (words !== undefined) return parseDate(words) ? words : undefined
  const raw = input.trim().toUpperCase().replace(/\s+/g, ' ')
  const parsed = parseDate(raw)
  const isShort = [parsed?.start, parsed?.end].some((date) => date && date.calendar !== 'FRENCH_R' && date.year >= 0 && date.year < MIN_YEAR)
  return parsed && !isShort ? raw : undefined
}

/** Texte à placer dans le champ de saisie. Une date dont le français serait ambigu, une année hébraïque seule par exemple, reste en GEDCOM. */
export function dateInputText(raw: string): string {
  const text = formatDate(raw)
  return readDateInput(text) === raw.trim().toUpperCase().replace(/\s+/g, ' ') ? text : raw
}

export const DATE_PRECISIONS = ['exact', 'about', 'before', 'after', 'between', 'period', 'from', 'to'] as const
export type DatePrecision = (typeof DATE_PRECISIONS)[number]
/** Date saisie avec une liste de précisions et un champ, ou deux pour « entre » et « de … à … ». */
export interface DateParts {
  /** Absente : la date est comprise, mais aucun choix de la liste ne la dit. */
  precision: DatePrecision | undefined
  first: string
  second: string
}
export const hasTwoDates = (precision: DatePrecision | undefined) => precision === 'between' || precision === 'period'

const PRECISION_WORDS: readonly (readonly [DatePrecision, RegExp])[] = [
  ['about', /^(?:vers|environ|env\.?|circa|ca\.?) (.+)$/i],
  ['before', /^avant (.+)$/i],
  ['after', /^apr[eè]s (.+)$/i],
  ['between', /^entre (.+) et (.+)$/i],
  ['between', /^(\d{4}) ?[-–/] ?(\d{4})$/],
  ['from', /^(?:[aà] partir (?:de |du |d['’])|depuis )(.+)$/i],
  ['to', /^jusqu['’](?:[aà] |au |en )(.+)$/i],
  ['period', /^(?:de |du |d['’])(.+) (?:[aà]|au|en) (.+)$/i],
]

function writeParts({ precision, first, second }: DateParts): string {
  switch (precision) {
    case undefined:
    case 'exact':
      return first
    case 'about':
      return `vers ${first}`
    case 'before':
      return `avant ${first}`
    case 'after':
      return `après ${first}`
    case 'between':
      return `entre ${first} et ${second}`
    case 'period':
      return `de ${first} à ${second}`
    case 'from':
      return `depuis ${first}`
    case 'to':
      return `jusqu’à ${first}`
  }
}

/** Sépare la précision de la date. Un texte que l'appli ne comprend pas, ou dont le sens changerait, reste entier. */
export function splitDateInput(input: string): DateParts {
  const whole: DateParts = { precision: 'exact', first: input, second: '' }
  const meaning = readDateInput(input)
  if (meaning === undefined) return whole
  const text = input.normalize('NFC').replace(/\s+/g, ' ').trim()
  const bare = (date = '') => date.replace(/^(?:le |l['’])/i, '')
  for (const [precision, words] of PRECISION_WORDS) {
    const found = words.exec(text)
    if (!found) continue
    const parts: DateParts = { precision, first: bare(found[1]), second: bare(found[2]) }
    if (readDateInput(writeParts(parts)) === meaning) return parts
  }
  return parseDate(meaning)?.kind === 'exact' ? whole : { ...whole, precision: undefined }
}

/** Texte de la date choisie. Une précision déjà écrite dans le champ l'emporte sur la liste. */
export function joinDateInput(parts: DateParts): string {
  const isBlank = parts.first.trim() === '' && (!hasTwoDates(parts.precision) || parts.second.trim() === '')
  if (isBlank) return ''
  return splitDateInput(parts.first).precision === 'exact' ? writeParts(parts).trim() : parts.first
}

/** Mots après lesquels une date commence. Après un mois ou un autre mot, des chiffres ne sont pas un jour. */
const BEFORE_DATE = /(?:^|[ '])(?:le|du|au|de|a|et|vers|environ|env\.?|avant|apres|entre|depuis)$/

/**
 * Texte du champ après une frappe : 12031845 devient 12/03/1845. Quatre chiffres peuvent être une année,
 * les « / » arrivent donc au cinquième. Seul un ajout à la fin compte : effacer ou corriger au milieu ne change rien d'autre.
 */
export function typeDate(before: string, after: string): string {
  if (after.length <= before.length || !after.startsWith(before)) return after
  const [, words = '', day = '', month = '', year = ''] =
    /^(.*?)(\d{1,2})\/(0\d|\d{2}(?=\d{3}))(\d{1,4})$/.exec(after) ?? /^(.*?)(\d{2})(\d{2})(\d{1,4})$/.exec(after) ?? []
  const isDate = Number(day) >= 1 && Number(day) <= 31 && Number(month) >= 1 && Number(month) <= 12
  const canStart = words === '' || (words.endsWith(' ') && BEFORE_DATE.test(normalize(words)))
  return isDate && canStart ? `${words}${day}/${month}/${year}` : after
}
