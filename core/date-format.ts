import { calendarSpan, jdnToGregorian, type Calendar } from './calendars.ts'
import { parseDate, type CalendarDate, type ParsedDate } from './dates.ts'

const GREGORIAN_MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
]
export const MONTHS: Record<Calendar, readonly string[]> = {
  GREGORIAN: GREGORIAN_MONTHS,
  JULIAN: GREGORIAN_MONTHS,
  FRENCH_R: [
    'vendémiaire', 'brumaire', 'frimaire', 'nivôse', 'pluviôse', 'ventôse', 'germinal', 'floréal', 'prairial',
    'messidor', 'thermidor', 'fructidor', 'jour complémentaire',
  ],
  HEBREW: [
    'tichri', 'hechvan', 'kislev', 'tevet', 'chevat', 'adar I', 'adar', 'nissan', 'iyar', 'sivan', 'tamouz', 'av', 'eloul',
  ],
}
export const REPUBLICAN_YEARS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV']
const FRENCH_EXTRA_DAYS = 13

function yearText({ calendar, year }: CalendarDate): string {
  if (calendar === 'FRENCH_R') return `an ${REPUBLICAN_YEARS[year - 1] ?? year}`
  return year < 1 ? `${1 - year} av. J.-C.` : String(year)
}

/** Même date en calendrier grégorien. Pour un mois ou une année, l'année où elle commence. */
function gregorianText({ calendar, year, month, day }: CalendarDate): string {
  const span = calendarSpan(calendar, year, month, day)
  if (!span) return ''
  const start = jdnToGregorian(span[0])
  return simpleText({ calendar: 'GREGORIAN', year: start.year, ...(day !== undefined && { month: start.month, day: start.day }) })
}

function simpleText(date: CalendarDate): string {
  const { calendar, month, day } = date
  const isExtraDay = calendar === 'FRENCH_R' && month === FRENCH_EXTRA_DAYS
  const monthText = month === undefined ? '' : isExtraDay && day === undefined ? 'jours complémentaires' : MONTHS[calendar][month - 1]
  const dayText = day === undefined ? '' : day === 1 ? '1er' : isExtraDay ? `${day}e` : String(day)
  const text = [dayText, monthText, yearText(date)].filter(Boolean).join(' ')
  if (calendar === 'JULIAN') return `${text} (calendrier julien)`
  return calendar === 'GREGORIAN' ? text : `${text} (${gregorianText(date)})`
}

const withArticle = (date: CalendarDate) => (date.day === undefined ? simpleText(date) : `le ${simpleText(date)}`)

function from(date: CalendarDate): string {
  const text = simpleText(date)
  if (date.day !== undefined) return `du ${text}`
  return /^[aeiou]/.test(text) ? `d’${text}` : `de ${text}`
}
const until = (date: CalendarDate, word: 'à' | 'en') => `${date.day === undefined ? word : 'au'} ${simpleText(date)}`

/** Date GEDCOM en français. Un texte non compris est rendu tel quel, jamais deviné. */
export function formatDate(raw: string): string {
  const date = parseDate(raw)
  return date ? formatParsedDate(date) : raw
}

export function formatParsedDate({ kind, start, end = start }: ParsedDate): string {
  switch (kind) {
    case 'exact':
      return simpleText(start)
    case 'about':
      return `vers ${withArticle(start)}`
    case 'estimated':
      return `vers ${withArticle(start)} (estimé)`
    case 'calculated':
      return `vers ${withArticle(start)} (calculé)`
    case 'before':
      return `avant ${withArticle(start)}`
    case 'after':
      return `après ${withArticle(start)}`
    case 'between':
      return `entre ${withArticle(start)} et ${withArticle(end)}`
    case 'period':
      return `${from(start)} ${until(end, 'à')}`
    case 'from':
      return `à partir ${from(start)}`
    case 'to':
      return `jusqu’${until(start, 'en')}`
  }
}

/**
 * Date en deux morceaux, pour une chronologie : l'année à part, puis le reste.
 * Une date approchée garde son texte entier, et son année est marquée « v. », « av. » ou « ap. ».
 */
export function splitDate(raw: string): { year?: string; text: string; /** L'année n'est pas dans `text`. */ isSplit?: true } {
  const date = parseDate(raw)
  if (!date) return { text: raw }
  const { kind, start } = date
  const isPlain = start.calendar === 'GREGORIAN'
  if (kind === 'exact' && isPlain) return { year: yearText(start), text: simpleText(start).slice(0, -yearText(start).length).trim(), isSplit: true }
  const span = calendarSpan(start.calendar, start.year, start.month, start.day)
  // Un an républicain est à cheval sur deux années : seule une date au jour près en désigne une.
  if (!span || (!isPlain && start.day === undefined) || start.year < 1) return { text: formatParsedDate(date) }
  const mark = { exact: '', about: 'v. ', estimated: 'v. ', calculated: 'v. ', before: 'av. ', after: 'ap. ', between: undefined, period: undefined, from: undefined, to: undefined }[kind]
  return { ...(mark !== undefined && { year: `${mark}${jdnToGregorian(span[0]).year}` }), text: formatParsedDate(date) }
}

/** Date dans une phrase : « le 12 mars 1802 », « en mars 1802 », « vers 1802 ». Un texte non compris reste entre parenthèses. */
export function whenText(raw: string): string {
  const date = parseDate(raw)
  if (!date) return `(${raw})`
  if (date.kind !== 'exact') return formatParsedDate(date)
  if (date.start.day !== undefined) return withArticle(date.start)
  const text = simpleText(date.start)
  return text.startsWith('an ') ? `en l’${text}` : `en ${text}`
}

const AGE_UNITS: Record<string, readonly [one: string, many: string]> = {
  y: ['an', 'ans'], m: ['mois', 'mois'], w: ['semaine', 'semaines'], d: ['jour', 'jours'],
}

/** Âge GEDCOM en français : « > 60y » donne « plus de 60 ans ». */
export function formatAge(raw: string): string {
  const [, bound, parts] = /^([<>])?\s*((?:\d+[ymwd]\s*)+)$/.exec(raw.trim()) ?? []
  if (parts === undefined) return raw
  const text = parts
    .trim()
    .split(/\s+/)
    .map((part) => {
      const count = Number(part.slice(0, -1))
      return `${count} ${AGE_UNITS[part.slice(-1)]![count < 2 ? 0 : 1]}`
    })
    .join(' ')
  return bound === '>' ? `plus de ${text}` : bound === '<' ? `moins de ${text}` : text
}
