import type { CompactEvent } from './compact.ts'
import { parseDate } from '../dates/dates.ts'

/** Lecture des événements d'une vie : ce qui a eu lieu, et ce qu'on en sait. */

/** Événements acceptés pour une naissance ou un décès, le premier étant celui attendu. */
export const BIRTH_TAGS = ['BIRT', 'CHR', 'BAPM']
export const DEATH_TAGS = ['DEAT', 'BURI', 'CREM']

/** Ce qu'on sait d'une date, du moins au plus précis. */
const DATE_STATES = ['missing', 'vague', 'complete'] as const
export type DateState = (typeof DATE_STATES)[number]
export type DateText = Pick<CompactEvent, 'date' | 'phrase'>

/** Complète au jour près. Une année seule laisse encore l'acte à trouver. */
export function dateState({ date, phrase }: DateText, parsed = date ? parseDate(date) : null): DateState {
  if (parsed?.kind === 'exact' && parsed.min === parsed.max) return 'complete'
  return date || phrase ? 'vague' : 'missing'
}

/** La norme : une date, un lieu ou « Y » affirment qu'un événement a eu lieu. Sinon, le fichier en parle seulement. */
export const hasHappened = ({ value, date, phrase, place }: { value?: string | null | undefined; date?: string | null | undefined; phrase?: string | null | undefined; place?: string | null | undefined }): boolean =>
  Boolean(date || phrase || place || value === 'Y')

/** Réunit les événements d'une même sorte : la meilleure date, puis le premier lieu et la première preuve. */
export function eventFrom(events: readonly (CompactEvent & { tag: string })[], tags: readonly string[]): CompactEvent | undefined {
  const known = tags.flatMap((tag) => events.filter((event) => event.tag === tag))
  const [first] = known
  if (!first) return undefined
  const rank = (event: DateText) => DATE_STATES.indexOf(dateState(event))
  const { tag, date, phrase } = known.length === 1 ? first : known.reduce((best, one) => (rank(one) > rank(best) ? one : best))
  const place = known.find((one) => one.place !== undefined)?.place
  return {
    ...(tag !== tags[0] && { tag }),
    ...(date && { date }),
    ...(phrase && { phrase }),
    ...(place !== undefined && { place }),
    ...(known.some(({ hasProof }) => hasProof) && { hasProof: true as const }),
  }
}
