import type { Ancestors } from '../tree/ancestors.ts'
import { gregorianToJdn, jdnToGregorian } from '../dates/calendars.ts'
import type { CompactEvent, TreeIndex } from '../tree/compact.ts'
import { parseDate } from '../dates/dates.ts'

/** Naissance, mariage ou décès d'un ancêtre, un même jour de l'année. */
export interface DayEvent {
  /** Événement d'où vient la date : un baptême peut tenir lieu de naissance. */
  tag: string
  /** L'ancêtre, puis l'autre conjoint pour un mariage. */
  personIds: number[]
  /** Année grégorienne. */
  year: number
  /** Années écoulées, au moins une. */
  years: number
  /** Un 29 février, montré le 28 parce que l'année n'en a pas. */
  isLeapDay?: true
}

const hasLeapDay = (year: number) => jdnToGregorian(gregorianToJdn(year, 2, 29)).month === 2

/**
 * Ce qui est arrivé aux ancêtres de la racine à la date du jour, du plus proche au plus lointain. Seule une date sûre au
 * jour près compte. `today` est un jour julien. L'arbre d'un invité est déjà masqué par le serveur.
 */
export function onThisDay({ personOf, unions }: TreeIndex, { rootId, numbers }: Ancestors, today: number): DayEvent[] {
  const now = jdnToGregorian(today)
  const isLastOfFebruary = now.month === 2 && now.day === 28 && !hasLeapDay(now.year)

  const read = (event: CompactEvent | undefined, usualTag: string, personIds: number[]): DayEvent[] => {
    const date = event?.date ? parseDate(event.date) : null
    if (date?.kind !== 'exact' || date.min === null || date.min !== date.max) return []
    const { year, month, day } = jdnToGregorian(date.min)
    const isLeapDay = isLastOfFebruary && month === 2 && day === 29
    if (year >= now.year || !(isLeapDay || (month === now.month && day === now.day))) return []
    return [{ tag: event?.tag ?? usualTag, personIds, year, years: now.year - year, ...(isLeapDay && { isLeapDay }) }]
  }

  const seen = new Set<number>()
  // Les numéros Sosa sont rangés par génération.
  return [...numbers.keys()].flatMap((id) => {
    const person = personOf.get(id)
    if (id === rootId || !person || person.isHidden) return []
    const weddings = (unions.get(id) ?? []).flatMap((family) => {
      // Un couple d'ancêtres n'est montré qu'une fois.
      if (seen.has(family.id) || family.partners.some((one) => personOf.get(one)?.isHidden)) return []
      seen.add(family.id)
      return read(family.marriage, 'MARR', [id, ...family.partners.filter((one) => one !== id)])
    })
    return [...read(person.birth, 'BIRT', [id]), ...weddings, ...read(person.death, 'DEAT', [id])]
  })
}
