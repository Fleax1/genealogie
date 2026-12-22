import { generationOf, parentageOf, type Ancestors } from './ancestors.ts'
import { couplesOf } from './family-statistics.ts'
import { communeOf, type Facts, type JobGroup, type Selection } from './statistics.ts'
import { searchKey } from './text.ts'

/** Statistiques sur les lieux. Le fichier donne des noms, sans coordonnées : la distance est celle des divisions, pas des kilomètres. */

const LANGUAGES = ['fr', 'en', 'es', 'pt', 'it', 'de']
/** Départements et territoires français, que la norme des pays compte à part. */
const FRENCH_LANDS = ['GP', 'MQ', 'GF', 'RE', 'YT', 'PM', 'BL', 'MF', 'NC', 'PF', 'WF', 'TF']
let countries: ReadonlySet<string> | undefined

/** Noms de pays dans les langues courantes des fichiers. */
export function isCountry(text: string): boolean {
  if (!countries) {
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
    const codes = letters.flatMap((one) => letters.map((other) => one + other)).filter((code) => !FRENCH_LANDS.includes(code))
    countries = new Set(['Angleterre', 'Écosse', 'Pays de Galles', 'England', 'Scotland', 'Wales', 'USA', 'Hollande', ...LANGUAGES.flatMap((language) => {
      const names = new Intl.DisplayNames(language, { type: 'region', fallback: 'none' })
      return codes.flatMap((code) => names.of(code) ?? [])
    })].map(searchKey))
  }
  return countries.has(searchKey(text))
}

/** Du plus proche au plus lointain. « far » : autre département ou région, sans preuve d'un autre pays. */
export const DISTANCES = ['commune', 'region', 'far', 'abroad'] as const
export type Distance = (typeof DISTANCES)[number]

/** Compare deux lieux. undefined si l'un des deux n'en dit pas assez. */
export function distanceBetween(one: string, other: string): Distance | undefined {
  const read = (place: string) => {
    const commune = searchKey(communeOf(place))
    const parts = place.replace(/\([^)]*\)/g, ' ').split(',').filter((part) => /\p{L}/u.test(part)).map(searchKey)
    const country = parts.findLast(isCountry)
    return { commune: isCountry(commune) ? '' : commune, country, regions: parts.filter((part) => part !== commune && part !== country) }
  }
  const [a, b] = [read(one), read(other)]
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
