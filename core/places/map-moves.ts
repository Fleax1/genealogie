import { branchOf, generationOf, keepsNumber, type AncestorFilter, type Ancestors, type Branch } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { distanceKm, isApproximate, type Located, type Position } from './gazetteer.ts'
import { spotKey } from './map-events.ts'

/** Déplacements de l'ascendance : d'où vient chaque ancêtre, et où est né l'enfant dont descend la racine. */

/** Événement qui donne le lieu d'une personne, du plus au moins parlant. */
export type HomeSource = 'birth' | 'marriage' | 'death'
export interface Home {
  id: number
  place: number
  located: Located
  via: HomeSource
}

/** Lieu d'une personne : sa naissance ou son baptême, sinon un mariage, sinon son décès. */
export function homeOf({ personOf, unions }: TreeIndex, id: number, placeOf: (place: number) => Located | undefined): Home | undefined {
  const person = personOf.get(id)
  if (!person || person.isHidden) return undefined
  const read = (via: HomeSource, place: number | undefined): Home | undefined => {
    const located = place === undefined ? undefined : placeOf(place)
    return located && { id, place: place!, located, via }
  }
  let home = read('birth', person.birth?.place)
  for (const { marriage } of unions.get(id) ?? []) home ??= read('marriage', marriage?.place)
  return home ?? read('death', person.death?.place)
}

export interface AncestorMove {
  /** L'ancêtre, puis son descendant le plus proche dont le lieu est connu. */
  from: Home
  to: Home
  /** Génération de l'ancêtre. La racine est la génération 1. */
  generation: number
  branch: Branch
  /** Ancêtres sans lieu connu, entre les deux. */
  skipped: number
  /** À vol d'oiseau. Absente si l'un des deux lieux est approximatif. */
  km?: number
}

export interface Journey {
  moves: AncestorMove[]
  /** Lieux de chaque génération, chaque personne une fois. */
  homes: ReadonlyMap<number, readonly Home[]>
  /** Ancêtres sans aucun lieu placé. */
  lost: number[]
}

/** Remonte les numéros Sosa. Un couple d'ancêtres commun à deux lignées compte une fois par branche. */
export function ancestorMoves(tree: TreeIndex, { numbers }: Ancestors, placeOf: (place: number) => Located | undefined, filter: AncestorFilter = {}): Journey {
  const people = new Map<bigint, number>()
  const known = new Map<number, Home | undefined>()
  for (const [id, list] of numbers) {
    const kept = list.filter((sosa) => keepsNumber(sosa, filter))
    if (kept.length === 0 || tree.personOf.get(id)?.isHidden) continue
    known.set(id, homeOf(tree, id, placeOf))
    for (const sosa of kept) people.set(sosa, id)
  }

  const moves = new Map<string, AncestorMove>()
  const homes = new Map<number, Map<number, Home>>()
  for (const [sosa, id] of people) {
    const from = known.get(id)
    if (!from) continue
    const generation = generationOf(sosa)
    if (!homes.has(generation)) homes.set(generation, new Map())
    homes.get(generation)!.set(id, from)

    const branch = branchOf(sosa)
    if (!branch) continue
    let skipped = 0
    let child = sosa >> 1n
    let to: Home | undefined
    for (; child > 0n && !to; child >>= 1n) {
      to = known.get(people.get(child) ?? 0)
      if (!to) skipped++
    }
    const key = `${generation}.${branch}.${id}.${to?.id}`
    if (!to || moves.has(key)) continue
    const isRough = isApproximate(from.located) || isApproximate(to.located)
    moves.set(key, { from, to, generation, branch, skipped, ...(!isRough && { km: distanceKm(from.located.at, to.located.at) }) })
  }
  return {
    moves: [...moves.values()].sort((a, b) => a.generation - b.generation),
    homes: new Map([...homes].sort(([a], [b]) => a - b).map(([generation, list]) => [generation, [...list.values()]])),
    lost: [...known].flatMap(([id, home]) => (home ? [] : [id])),
  }
}

/** Trait de la carte : des ancêtres d'une même branche partis d'un même endroit pour un autre, à la même génération. */
export interface Flow {
  key: string
  generation: number
  branch: Branch
  from: Position
  to: Position
  moves: readonly AncestorMove[]
  isApproximate: boolean
}

/** Réunit les déplacements qui suivent le même trajet. Rester sur place ne trace rien. */
export function flowsOf(moves: readonly AncestorMove[]): Flow[] {
  const flows = new Map<string, { first: AncestorMove; moves: AncestorMove[] }>()
  for (const move of moves) {
    const [start, end] = [spotKey(move.from.located), spotKey(move.to.located)]
    if (start === end) continue
    const key = `${move.generation}.${move.branch}.${start}.${end}`
    const flow = flows.get(key)
    if (flow) flow.moves.push(move)
    else flows.set(key, { first: move, moves: [move] })
  }
  return [...flows].map(([key, { first: { generation, branch, from, to }, moves }]) => ({
    key, generation, branch, from: from.located.at, to: to.located.at, moves, isApproximate: moves.some(({ km }) => km === undefined),
  }))
}

/** Courbe entre deux points, départ et arrivée compris. Deux trajets inverses ne se superposent pas. `bend` écarte deux branches. */
export function curveBetween([lat1, lng1]: Position, [lat2, lng2]: Position, steps = 32, bend = 1): Position[] {
  // Par le plus court : une carte peut dépasser 180° de longitude.
  const across = lng2 - lng1
  const width = across > 180 ? across - 360 : across < -180 ? across + 360 : across
  const height = lat2 - lat1
  const [bendLat, bendLng] = [lat1 + height / 2 + width * 0.12 * bend, lng1 + width / 2 - height * 0.18 * bend]
  return Array.from({ length: steps + 1 }, (_, step): Position => {
    const t = step / steps
    const at = (start: number, bend: number, end: number) => (1 - t) ** 2 * start + 2 * t * (1 - t) * bend + t ** 2 * end
    return [Math.max(-85, Math.min(85, at(lat1, bendLat, lat2))), at(lng1, bendLng, lng1 + width)]
  })
}

/** Même endroit, à la précision des listes. */
export const SAME_PLACE_KM = 1
export interface MoveSummary {
  /** Ancêtres dont le trajet est connu. */
  people: number
  /** Restés dans la même commune. */
  settled: number
  /** Trajets mesurables, et leur valeur du milieu. */
  measured: number
  median: number | undefined
  longest: AncestorMove | undefined
}

export function summarizeMoves(moves: readonly AncestorMove[]): MoveSummary {
  // Un ancêtre présent dans deux branches n'est compté qu'une fois.
  const own = [...new Map(moves.map((move) => [move.from.id, move])).values()]
  const measured = own.filter(({ km }) => km !== undefined).sort((a, b) => a.km! - b.km!)
  const middle = measured.length / 2
  const median = measured.length === 0 ? undefined : (measured[Math.ceil(middle) - 1]!.km! + measured[Math.floor(middle)]!.km!) / 2
  return {
    people: own.length, measured: measured.length, median, settled: measured.filter(({ km }) => km! < SAME_PLACE_KM).length,
    longest: measured.at(-1),
  }
}
