import type { CompactEvent, CompactPerson, TreeIndex } from '../tree/compact.ts'
import { FIELD_LABELS, FIELD_STATES, isSought, MISSING_FIELDS, STATE_LABELS, type FieldState, type FieldStatus, type MissingField, type Statuses } from './missing.ts'
import { PERIOD_FIELDS, type Periods } from '../tree/periods.ts'
import { listByName, searchPeople, type SearchIndex } from '../tree/search.ts'
import { searchKey } from '../text/text.ts'

export const PLACE_EVENTS = ['any', 'birth', 'marriage', 'death'] as const
export type PlaceEvent = (typeof PLACE_EVENTS)[number]

/** Toutes les conditions s'ajoutent. Un texte vide ou une liste vide ne filtre rien. */
export interface MissingFilter {
  name: string
  place: string
  event: PlaceEvent
  /** États acceptés, par colonne. */
  states: Partial<Record<MissingField, FieldState[]>>
}

export interface MissingSort {
  by: MissingField | 'name'
  isReversed?: boolean
}

export interface MissingSource {
  tree: TreeIndex
  index: SearchIndex
  statusesOf: (id: number) => Statuses
  /** Filtre « Ancêtres directs », quand il est actif. */
  isKept?: ((id: number) => boolean) | undefined
}

/** Vrai si un événement de la personne a eu lieu là. Chaque mot cherché commence un mot du lieu, à la suite. */
export function placeTest({ places, personOf, unions }: TreeIndex, text: string, event: PlaceEvent): ((id: number) => boolean) | undefined {
  const query = searchKey(text)
  if (!query) return undefined
  const found = new Set(places.flatMap((place, rank) => (` ${searchKey(place)}`.includes(` ${query}`) ? [rank] : [])))
  const isThere = (one: CompactEvent | undefined) => one?.place !== undefined && found.has(one.place)
  const isAsked = (one: PlaceEvent) => event === 'any' || event === one
  return (id) =>
    (isAsked('birth') && isThere(personOf.get(id)?.birth)) ||
    (isAsked('death') && isThere(personOf.get(id)?.death)) ||
    (isAsked('marriage') && (unions.get(id) ?? []).some(({ marriage }) => isThere(marriage)))
}

/** Personnes du tableau, dans l'ordre. */
export function listMissing({ tree, index, statusesOf, isKept }: MissingSource, filter: MissingFilter, sort: MissingSort = { by: 'name' }): number[] {
  const named = filter.name.trim()
    ? new Set(searchPeople(index, filter.name, Infinity, isKept).results.map(({ person }) => person.id))
    : undefined
  const isThere = placeTest(tree, filter.place, filter.event)
  const states = Object.entries(filter.states).filter(([, accepted]) => accepted.length > 0) as [MissingField, FieldState[]][]
  const ids = listByName(index, isKept)
    .map(({ id }) => id)
    .filter((id) => {
      if ((named && !named.has(id)) || (isThere && !isThere(id))) return false
      if (states.length === 0) return true
      const statuses = statusesOf(id)
      return states.every(([field, accepted]) => accepted.includes(statuses[field].state))
    })

  const { by, isReversed = false } = sort
  if (by === 'name') return isReversed ? ids.reverse() : ids
  const keys = new Map(ids.map((id) => {
    const { state, day = Infinity } = statusesOf(id)[by]
    return [id, { state: FIELD_STATES.indexOf(state), day }]
  }))
  /** Rien à chercher : toujours à la fin. */
  const last = FIELD_STATES.indexOf('ignored')
  const turn = isReversed ? -1 : 1
  // Le tri est stable : à égalité, l'ordre des noms reste.
  return ids.sort((a, b) => {
    const [one, other] = [keys.get(a)!, keys.get(b)!]
    if (one.state !== other.state) return (one.state >= last || other.state >= last ? 1 : turn) * (one.state - other.state)
    return one.day === other.day ? 0 : turn * (one.day < other.day ? -1 : 1)
  })
}

export type StateCounts = Record<MissingField, Record<FieldState, number>>

/** Nombre de personnes dans chaque état, par colonne. */
export function countStates(ids: Iterable<number>, statusesOf: (id: number) => Statuses): StateCounts {
  const counts = Object.fromEntries(MISSING_FIELDS.map((field) => [field, { missing: 0, vague: 0, complete: 0, ignored: 0, none: 0 }])) as StateCounts
  for (const id of ids) {
    const statuses = statusesOf(id)
    for (const field of MISSING_FIELDS) counts[field][statuses[field].state]++
  }
  return counts
}

/** Personnes, parmi celles choisies, dont l'information peut être ignorée, ou de nouveau signalée. */
export const markable = (ids: Iterable<number>, field: MissingField, statusesOf: (id: number) => Statuses, isMarked: boolean): number[] =>
  [...ids].filter((id) => {
    const { state } = statusesOf(id)[field]
    return isMarked ? isSought(state) : state === 'ignored'
  })

/** Explication qui suit un état : « Imprécis (baptême) ». */
export const statusDetail = ({ via, note }: FieldStatus): string => [via, note].filter(Boolean).join('. ')

function cell(text: string): string {
  // Un tableur exécuterait un texte qui commence comme une formule.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export interface CsvOptions {
  fields: readonly MissingField[]
  statusesOf: (id: number) => Statuses
  sosaOf: (id: number) => readonly bigint[] | undefined
  /** Ajoute une colonne de périodes probables par information datée. */
  periodsOf?: (id: number) => Periods
}

const CSV_NUMBERS = 3

/** Point-virgule, fins de ligne Windows et marque UTF-8 : ce qu'attend un tableur en français. */
export function missingCsv(people: readonly Pick<CompactPerson, 'id' | 'given' | 'surname'>[], { fields, statusesOf, sosaOf, periodsOf }: CsvOptions): string {
  const dated = periodsOf ? PERIOD_FIELDS.filter((field) => fields.includes(field)) : []
  const head = ['Nom', 'Prénoms', 'Sosa', ...fields.flatMap((field) => [FIELD_LABELS[field], `${FIELD_LABELS[field]} : état`]), ...dated.map((field) => `${FIELD_LABELS[field]} : période probable`)]
  const rows = people.map(({ id, given, surname }) => {
    const statuses = fields.length > 0 ? statusesOf(id) : undefined
    const columns = fields.flatMap((field) => {
      const status = statuses![field]
      const detail = statusDetail(status)
      const reason = detail && ` (${detail.charAt(0).toLowerCase()}${detail.slice(1)})`
      return [status.text ?? '', `${STATE_LABELS[status.state]}${reason}`]
    })
    const periods = dated.length > 0 ? periodsOf!(id) : {}
    return [surname, given, (sosaOf(id) ?? []).slice(0, CSV_NUMBERS).join(', '), ...columns, ...dated.map((field) => periods[field]?.text ?? '')]
  })
  return `\uFEFF${[head, ...rows].map((row) => `${row.map(cell).join(';')}\r\n`).join('')}`
}
