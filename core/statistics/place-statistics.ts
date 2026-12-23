import { generationOf, parentageOf, type Ancestors } from '../tree/ancestors.ts'
import { isCountry } from '../places/countries.ts'
export { isCountry }
import { couplesOf } from './family-statistics.ts'
import { distanceKm, isApproximate, type Located } from '../places/gazetteer.ts'
import { SAME_PLACE_KM } from '../places/map-moves.ts'
import { communeOf, type Facts, type JobGroup, type Selection } from './statistics.ts'
import { searchKey } from '../text/text.ts'

/** Statistiques sur les lieux. D'abord d'après les noms du fichier, puis en kilomètres pour les communes placées sur la carte. */

/** Du plus proche au plus lointain. « far » : autre département ou région, sans preuve d'un autre pays. */
export const DISTANCES = ['commune', 'region', 'far', 'abroad'] as const
export type Distance = (typeof DISTANCES)[number]

/** Commune, vide si le lieu n'en nomme pas, puis ce qui la situe. En clés de recherche. */
export function readPlace(place: string): { commune: string; country: string | undefined; regions: string[] } {
  const commune = searchKey(communeOf(place))
  const parts = place.replace(/\([^)]*\)/g, ' ').split(',').filter((part) => /\p{L}/u.test(part)).map(searchKey)
  const country = parts.findLast(isCountry)
  return { commune: isCountry(commune) ? '' : commune, country, regions: parts.filter((part) => part !== commune && part !== country) }
}

/** Compare deux lieux. undefined si l'un des deux n'en dit pas assez. */
export function distanceBetween(one: string, other: string): Distance | undefined {
  const [a, b] = [readPlace(one), readPlace(other)]
  if (a.country && b.country && a.country !== b.country) return 'abroad'
  if (!a.commune || !b.commune) return undefined
  if (a.commune === b.commune) return 'commune'
  if (a.regions.some((region) => b.regions.includes(region))) return 'region'
  return a.regions.length > 0 && b.regions.length > 0 ? 'far' : undefined
}

/** Compare des rangs de lieux, chaque paire une fois. */
function distances({ tree }: Facts) {
  const known = new Map<string, Distance | undefined>()
  return (one: number | undefined, other: number | undefined): Distance | undefined => {
    if (one === undefined || other === undefined) return undefined
    if (one === other) return isCountry(communeOf(tree.places[one]!)) ? undefined : 'commune'
    const key = one < other ? `${one}.${other}` : `${other}.${one}`
    if (!known.has(key)) known.set(key, distanceBetween(tree.places[one]!, tree.places[other]!))
    return known.get(key)
  }
}

/** Communes de naissance, de la plus à la moins fréquente. */
export function birthplaces({ facts, people }: Selection): JobGroup[] {
  const groups = new Map<string, { ids: number[]; texts: Map<string, number> }>()
  for (const { id } of people) {
    const rank = facts.tree.personOf.get(id)!.birth?.place
    const key = facts.communeAt(rank)
    if (!key || isCountry(key)) continue
    let group = groups.get(key)
    if (!group) groups.set(key, (group = { ids: [], texts: new Map() }))
    group.ids.push(id)
    const text = facts.tree.places[rank!]!
    group.texts.set(text, (group.texts.get(text) ?? 0) + 1)
  }
  return [...groups]
    .map(([key, { ids, texts }]) => ({ key, label: facts.communes.get(key)!, ids, texts: [...texts].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count) }))
    .sort((a, b) => b.ids.length - a.ids.length || a.label.localeCompare(b.label, 'fr'))
}

export interface Move {
  ids: number[]
  distance: Distance
  /** Siècle du mariage pour un couple, génération pour un enfant. Absent : inconnu, ou personne sans numéro Sosa. */
  period?: number | undefined
}

/** Naissances des deux conjoints. */
export function coupleDistances(selection: Selection): Move[] {
  const between = distances(selection.facts)
  const birthplace = (id: number) => selection.facts.tree.personOf.get(id)!.birth?.place
  return couplesOf(selection).flatMap(({ ids, century }): Move[] => {
    const distance = ids.length === 2 ? between(birthplace(ids[0]!), birthplace(ids[1]!)) : undefined
    return distance ? [{ ids, distance, period: century }] : []
  })
}

/** Première génération où une personne apparaît dans l'ascendance. */
export function generationIn(ancestors: Ancestors | undefined, id: number): number | undefined {
  const [first] = ancestors?.numbers.get(id) ?? []
  return first === undefined ? undefined : generationOf(first)
}

/** Naissance d'une personne et celle de ses parents par le sang. Le plus proche des deux compte. */
export function parentDistances({ facts, people, isKept }: Selection, ancestors: Ancestors | undefined): Move[] {
  const between = distances(facts)
  const birthplace = (id: number) => facts.tree.personOf.get(id)!.birth?.place
  return people.flatMap(({ id }): Move[] => {
    const parentage = parentageOf(facts.tree, id)
    if (!parentage || parentage.isAdoptive || birthplace(id) === undefined) return []
    const found = [parentage.father, parentage.mother].flatMap((parent) =>
      (parent !== undefined && parent !== id && isKept(parent) ? between(birthplace(id), birthplace(parent)) ?? [] : []))
    const distance = DISTANCES.find((one) => found.includes(one))
    return distance ? [{ ids: [id], distance, period: generationIn(ancestors, id) }] : []
  })
}

// Kilomètres

export type PlaceOf = (place: number) => Located | undefined

/** Classes de distance : au plus tant de kilomètres. La première est « même commune ». */
export const KM_CLASSES = [SAME_PLACE_KM, 10, 50, 200, Infinity] as const
export interface Trip {
  ids: number[]
  km: number
}
export interface Trips {
  trips: Trip[]
  /** Un lieu n'est connu que par sa région, son pays, ou un nom porté par plusieurs communes. */
  rough: number[][]
  /** Un lieu manque, ou n'est pas reconnu. */
  unknown: number[][]
}

function measure(list: readonly { ids: number[]; pairs: readonly (readonly [number | undefined, number | undefined])[] }[], placeOf: PlaceOf): Trips {
  const result: Trips = { trips: [], rough: [], unknown: [] }
  for (const { ids, pairs } of list) {
    const read = pairs.map((pair) => pair.map((place) => (place === undefined ? undefined : placeOf(place))))
    const known = read.flatMap(([one, other]) => (one && other ? [[one, other] as const] : []))
    const exact = known.flatMap(([one, other]) => (isApproximate(one) || isApproximate(other) ? [] : [distanceKm(one.at, other.at)]))
    if (exact.length > 0) result.trips.push({ ids, km: Math.min(...exact) })
    else result[known.length > 0 ? 'rough' : 'unknown'].push(ids)
  }
  return result
}

/** Distance entre les naissances des deux conjoints. */
export const coupleTrips = (selection: Selection, placeOf: PlaceOf): Trips => {
  const birthplace = (id: number) => selection.facts.tree.personOf.get(id)!.birth?.place
  return measure(couplesOf(selection).flatMap(({ ids }) => (ids.length === 2 ? [{ ids, pairs: [[birthplace(ids[0]!), birthplace(ids[1]!)] as const] }] : [])), placeOf)
}

/** Distance entre la naissance d'une personne et celle de ses parents par le sang. Le plus proche des deux compte. */
export function parentTrips({ facts, people, isKept }: Selection, placeOf: PlaceOf): Trips {
  const birthplace = (id: number) => facts.tree.personOf.get(id)!.birth?.place
  return measure(people.flatMap(({ id }) => {
    const parentage = parentageOf(facts.tree, id)
    if (!parentage || parentage.isAdoptive) return []
    const parents = [parentage.father, parentage.mother].filter((parent) => parent !== undefined && parent !== id && isKept(parent))
    return parents.length > 0 ? [{ ids: [id], pairs: parents.map((parent) => [birthplace(id), birthplace(parent!)] as const) }] : []
  }), placeOf)
}
