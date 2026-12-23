import { generationOf, sideOf, type Ancestors, type Side } from '../tree/ancestors.ts'
import type { CompactEvent } from '../tree/compact.ts'
import { couplesOf } from '../statistics/family-statistics.ts'
import type { FieldState, MissingField, Statuses } from './missing.ts'
import { generationIn } from '../statistics/place-statistics.ts'
import { SEASON_EVENTS, type SeasonEvent } from '../statistics/calendar-statistics.ts'
import type { Selection } from '../statistics/statistics.ts'

/** Avancement des recherches : ce qui est complet, par génération, d'après les règles de core/research/missing.ts. */

export const COMPLETENESS_FIELDS = ['birth', 'marriage', 'death', 'job', 'record'] as const satisfies readonly MissingField[]

export interface GenerationRow {
  /** Absent : personnes sans numéro Sosa. */
  generation?: number | undefined
  ids: number[]
  /** Ancêtres trouvés sur ceux qui existent en théorie : 2 parents, 4 grands-parents… Un implexe compte à chaque place. */
  places?: { found: number; expected: number }
  /** Personnes à qui l'information s'applique, par état. « Sans objet » et « ignoré » sont écartés. */
  fields: Record<(typeof COMPLETENESS_FIELDS)[number], Record<Exclude<FieldState, 'none' | 'ignored'>, number[]>>
}

export function completenessByGeneration({ people }: Pick<Selection, 'people'>, ancestors: Ancestors | undefined, statusesOf: (id: number) => Statuses, side?: Side): GenerationRow[] {
  const found = new Map<number, number>()
  for (const numbers of ancestors?.numbers.values() ?? []) {
    for (const sosa of numbers) if (!side || sosa === 1n || sideOf(sosa) === side) found.set(generationOf(sosa), (found.get(generationOf(sosa)) ?? 0) + 1)
  }
  const rows = new Map<number, GenerationRow>()
  for (const { id } of people) {
    const generation = generationIn(ancestors, id)
    const key = generation ?? Infinity
    let row = rows.get(key)
    if (!row) {
      const fields = Object.fromEntries(COMPLETENESS_FIELDS.map((field) => [field, { missing: [], vague: [], complete: [] }])) as unknown as GenerationRow['fields']
      rows.set(key, (row = { generation, ids: [], fields }))
      if (generation) row.places = { found: found.get(generation) ?? 0, expected: 2 ** (generation - (side && generation > 1 ? 2 : 1)) }
    }
    row.ids.push(id)
    const statuses = statusesOf(id)
    for (const field of COMPLETENESS_FIELDS) {
      const { state } = statuses[field]
      if (state !== 'none' && state !== 'ignored') row.fields[field][state].push(id)
    }
  }
  return [...rows].sort(([a], [b]) => a - b).map(([, row]) => row)
}

/** Naissances, mariages et décès connus, et ceux que le fichier appuie d'une source ou d'une image. */
export function provenFacts(selection: Selection): Record<SeasonEvent, { known: (readonly number[])[]; same: (readonly number[])[] }> {
  const result = Object.fromEntries(SEASON_EVENTS.map((kind) => [kind, { known: [], same: [] }])) as unknown as ReturnType<typeof provenFacts>
  const add = (kind: SeasonEvent, ids: readonly number[], event: CompactEvent | undefined) => {
    if (!event) return
    result[kind].known.push(ids)
    if (event.hasProof) result[kind].same.push(ids)
  }
  for (const { id } of selection.people) {
    const { birth, death } = selection.facts.tree.personOf.get(id)!
    add('birth', [id], birth)
    add('death', [id], death)
  }
  for (const { ids, family } of couplesOf(selection)) add('marriage', ids, family.marriage)
  return result
}
