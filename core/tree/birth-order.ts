import { calendarSpan } from '../dates/calendars.ts'
import type { CompactEvent, CompactFamily, TreeIndex } from './compact.ts'
import { parseDate } from '../dates/dates.ts'

/** Repère de classement, pas une date exacte : premier jour de la date écrite, sans la marge des dates approchées. */
export function momentOf(event: Pick<CompactEvent, 'date'> | undefined): number | undefined {
  const date = event?.date === undefined ? null : parseDate(event.date)
  return date ? calendarSpan(date.start.calendar, date.start.year, date.start.month, date.start.day)?.[0] : undefined
}

/** Du plus ancien au plus récent. Sans date, un élément reste derrière celui qu'il suit dans le fichier. */
export function chronological<T>(list: readonly T[], moment: (one: T) => number | undefined): T[] {
  let last = -Infinity
  return list
    .map((one) => ({ one, at: (last = moment(one) ?? last) }))
    .toSorted((a, b) => (a.at === b.at ? 0 : a.at - b.at))
    .map(({ one }) => one)
}

/** Enfants d'une famille, par ordre de naissance. Seule règle de l'appli : fiche, arbres et documents l'utilisent. */
export const childrenOf = ({ personOf }: Pick<TreeIndex, 'personOf'>, family: CompactFamily) =>
  chronological([...new Set(family.children)].filter((id) => personOf.has(id)), (id) => momentOf(personOf.get(id)!.birth))
