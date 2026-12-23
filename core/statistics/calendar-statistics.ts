import { jdnToGregorian } from '../dates/calendars.ts'
import type { CompactEvent } from '../tree/compact.ts'
import { couplesOf } from './family-statistics.ts'
import type { Selection } from './statistics.ts'

/** Saison des événements, dans le calendrier grégorien. */

export const SEASON_EVENTS = ['birth', 'marriage', 'death'] as const
export type SeasonEvent = (typeof SEASON_EVENTS)[number]

export interface Season {
  /** Personnes ou couples, de janvier à décembre. */
  months: (readonly number[])[][]
  /** Événements datés sans que le mois soit sûr. */
  vague: (readonly number[])[]
}

export function seasonOf(selection: Selection, kind: SeasonEvent): Season {
  const { facts, people } = selection
  const result: Season = { months: Array.from({ length: 12 }, () => []), vague: [] }
  const events: { ids: readonly number[]; event: CompactEvent | undefined }[] = kind === 'marriage'
    ? couplesOf(selection).map(({ ids, family }) => ({ ids, event: family.marriage }))
    : people.map(({ id }) => ({ ids: [id], event: facts.tree.personOf.get(id)![kind] }))
  for (const { ids, event } of events) {
    if (!event?.date && !event?.phrase) continue
    const at = facts.moment(event)
    const [first, last] = at ? [jdnToGregorian(at.min), jdnToGregorian(at.max)] : []
    if (first && last && first.year === last.year && first.month === last.month) result.months[first.month - 1]!.push(ids)
    else result.vague.push(ids)
  }
  return result
}
