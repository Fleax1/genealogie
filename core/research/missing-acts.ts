import { branchOf, type Ancestors, type Branch } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { displayName, UNNAMED } from '../text/names.ts'
import type { PeriodField } from '../tree/periods.ts'
import { actsFor, type ActSource, type NextAct } from './research.ts'
import { communeOf } from '../statistics/statistics.ts'
import { searchKey } from '../text/text.ts'

/** Tous les actes qui manquent dans un arbre, un par ligne. Quels actes manquent : core/research/research.ts. */

export interface MissingAct {
  key: string
  /** Une personne, ou les deux époux. La première est celle dont la fiche a donné la ligne. */
  personIds: readonly number[]
  act: NextAct
  /** Déjà cherché sans succès là où il devrait être, d'après le journal. */
  isSearched: boolean
}

/** `ids` : les personnes gardées par le filtre, dans l'ordre voulu. Un mariage n'y est qu'une fois. */
export function missingActs(source: ActSource, ids: Iterable<number>): MissingAct[] {
  const { tree, statusesOf } = source
  const rows = new Map<string, MissingAct>()
  for (const id of ids) {
    const person = tree.personOf.get(id)
    if (!person || person.isHidden || displayName(person) === UNNAMED) continue
    const statuses = statusesOf(id)
    if (statuses.isYoung) continue
    const { acts, searched = [] } = actsFor(source, id, statuses)
    for (const [list, isSearched] of [[acts, false], [searched, true]] as const) {
      for (const act of list) {
        const key = `${act.field}.${act.familyId ?? id}`
        // La période d'un mariage est parfois connue d'un seul des époux.
        if (rows.has(key) && !(act.period && !rows.get(key)!.act.period)) continue
        rows.set(key, { key, personIds: [id, ...(act.partnerId === undefined ? [] : [act.partnerId])], act, isSearched })
      }
    }
  }
  return [...rows.values()]
}

export const placeOfAct = ({ where, hint }: NextAct): string | undefined => where ?? hint?.place
export const communeOfAct = (act: NextAct): string => communeOf(placeOfAct(act) ?? '')

export interface ActFilter {
  /** Nom ou commune. */
  text: string
  field: PeriodField | 'all'
  branch: Branch | 'all'
  /** Années, bornes comprises. */
  from: number | null
  to: number | null
}
export const emptyActFilter = (): ActFilter => ({ text: '', field: 'all', branch: 'all', from: null, to: null })

/** Toutes les conditions s'ajoutent. Un acte sans aucune date possible ne passe pas un filtre d'années. */
export function filterActs<Row extends MissingAct>(rows: readonly Row[], { personOf }: Pick<TreeIndex, 'personOf'>, { text, field, branch, from, to }: ActFilter, ancestors?: Ancestors): Row[] {
  const words = searchKey(text).split(' ').filter(Boolean)
  const keys = new Map<string, string>()
  const keyOf = (one: string) => {
    let key = keys.get(one)
    if (key === undefined) keys.set(one, (key = ` ${searchKey(one)}`))
    return key
  }
  return rows.filter(({ act, personIds }) => {
    if (field !== 'all' && act.field !== field) return false
    if (branch !== 'all' && !personIds.some((id) => ancestors?.numbers.get(id)?.some((sosa) => branchOf(sosa) === branch))) return false
    if ((from !== null || to !== null) && (!act.years || (act.years.to ?? Infinity) < (from ?? -Infinity) || (act.years.from ?? -Infinity) > (to ?? Infinity))) return false
    if (words.length === 0) return true
    const texts = [...personIds.map((id) => keyOf(displayName(personOf.get(id)))), keyOf(placeOfAct(act) ?? '')]
    return texts.some((one) => words.every((word) => one.includes(` ${word}`)))
  })
}

export const ACT_ORDERS = ['name', 'commune', 'date'] as const
export type ActOrder = (typeof ACT_ORDERS)[number]

/** Lignes sous un même titre : une commune, de la plus chargée à la moins chargée, ou dix années. */
export interface ActGroup {
  /** Vide : lieu ou date inconnus, toujours en dernier. */
  title: string
  rows: MissingAct[]
}

export function groupActs(rows: readonly MissingAct[], order: ActOrder): ActGroup[] {
  if (order === 'name') return rows.length > 0 ? [{ title: '', rows: [...rows] }] : []
  const groups = new Map<string, ActGroup>()
  const startOf = ({ act: { years } }: MissingAct) => years?.from ?? years?.to
  for (const row of rows) {
    const start = startOf(row)
    // Dix ans par titre : assez pour ouvrir une table décennale.
    const title = order === 'commune' ? communeOfAct(row.act) : start === undefined ? '' : `${Math.floor(start / 10) * 10} à ${Math.floor(start / 10) * 10 + 9}`
    const key = searchKey(title)
    const group = groups.get(key)
    if (group) group.rows.push(row)
    else groups.set(key, { title, rows: [row] })
  }
  // Dans une commune, les actes se suivent comme dans les registres.
  for (const group of groups.values()) group.rows.sort((a, b) => (startOf(a) ?? 9999) - (startOf(b) ?? 9999))
  return [...groups.values()].sort((a, b) => Number(a.title === '') - Number(b.title === '') ||
    (order === 'commune' ? b.rows.length - a.rows.length || a.title.localeCompare(b.title, 'fr') : a.title.localeCompare(b.title, 'fr', { numeric: true })))
}
