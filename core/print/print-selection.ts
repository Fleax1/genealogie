import type { AncestorFilter } from '../tree/ancestors.ts'
import { FIELD_LABELS, FIELD_STATES, MISSING_FIELDS, STATE_LABELS } from '../research/missing.ts'
import type { MissingFilter, PlaceEvent } from '../research/missing-list.ts'
import { centuryLabel, SCOPE_LABELS, SEX_LABELS, type Scope } from '../statistics/stat-source.ts'
import type { StatisticsFilter } from '../statistics/statistics.ts'
import { lowerFirst } from '../tree/kinship.ts'

/** Dit en mots quelles personnes un document compte. Une feuille imprimée n'a plus les réglages de l'écran à côté d'elle. */

const SIDES = { paternal: 'côté paternel', maternal: 'côté maternel' }
export function describeAncestors(filter: AncestorFilter | undefined): string[] {
  if (!filter) return []
  const { side, from = 1, to } = filter
  const range = to !== undefined && to === from ? `génération ${from}` : to !== undefined ? `générations ${from} à ${to}` : from > 1 ? `à partir de la génération ${from}` : ''
  return ['ancêtres directs', side ? SIDES[side] : '', range].filter(Boolean)
}

export function describeStatistics({ sex, century, place }: StatisticsFilter): string[] {
  return [
    sex ? SEX_LABELS[sex].toLowerCase() : '', century === undefined ? '' : century === 'none' ? 'naissance non datée' : `nés au ${centuryLabel(century)} siècle`,
    place.trim() ? `lieu « ${place.trim()} »` : '',
  ].filter(Boolean)
}
export const describeScope = (scope: Scope): string[] => (scope === 'same' ? [] : [lowerFirst(SCOPE_LABELS[scope])])

const EVENTS: Record<PlaceEvent, string> = { any: 'lieu', birth: 'né à', marriage: 'marié à', death: 'mort à' }
export function describeMissing({ name, place, event, states }: MissingFilter): string[] {
  return [
    ...(name.trim() ? [`nom « ${name.trim()} »`] : []), ...(place.trim() ? [`${EVENTS[event]} « ${place.trim()} »`] : []),
    ...MISSING_FIELDS.flatMap((field) => {
      const wanted = states[field] ?? []
      return wanted.length > 0 ? [`${lowerFirst(FIELD_LABELS[field])} : ${FIELD_STATES.filter((state) => wanted.includes(state)).map((state) => lowerFirst(STATE_LABELS[state])).join(' ou ')}`] : []
    }),
  ]
}
/** « 12 personnes : ancêtres directs, hommes. » */
export const describePeople = (count: string, parts: readonly string[]): string => (parts.length > 0 ? `${count} : ${parts.join(', ')}.` : `${count}, tout l’arbre.`)
