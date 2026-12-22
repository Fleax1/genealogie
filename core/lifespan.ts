import { calendarSpan, jdnToGregorian } from './calendars.ts'
import { parseDate, type CalendarDate } from './dates.ts'

const yearOf = ({ calendar, year, month, day }: CalendarDate) => {
  const span = calendarSpan(calendar, year, month, day)
  return span ? jdnToGregorian(span[0]).year : year
}

/** Année d'une date, en calendrier grégorien : « 1802 », « vers 1802 ». undefined si la date n'est pas comprise. */
export function yearLabel(dateText: string): string | undefined {
  const date = parseDate(dateText)
  if (!date) return undefined
  const start = String(yearOf(date.start))
  switch (date.kind) {
    case 'about':
    case 'estimated':
    case 'calculated':
      return `vers ${start}`
    case 'before':
    case 'to':
      return `avant ${start}`
    case 'after':
    case 'from':
      return `après ${start}`
    default: {
      const end = date.end ? String(yearOf(date.end)) : start
      return end === start ? start : `${start}/${end}`
    }
  }
}

/** Vie en une ligne, pour distinguer deux homonymes dans une liste. */
export function lifespan(birth: string | undefined, death: string | undefined): string {
  const born = birth === undefined ? undefined : yearLabel(birth)
  const died = death === undefined ? undefined : yearLabel(death)
  if (born && died) return `${born} – ${died}`
  // Signes d'usage en généalogie, qui évitent d'accorder avec un sexe parfois inconnu.
  if (born) return `° ${born}`
  return died ? `† ${died}` : ''
}

/** Même vie avec des signes, quand la place manque : « ~1802 – <1850 ». */
export const shortLife = (life: string) => life.replaceAll('vers ', '~').replaceAll('avant ', '<').replaceAll('après ', '>')
