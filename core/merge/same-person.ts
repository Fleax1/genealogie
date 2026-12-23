import type { CompactPerson, TreeIndex } from '../tree/compact.ts'
import { runSteps, stepDuplicates, type Duplicate, type Pair } from './duplicates.ts'
import { searchKey } from '../text/text.ts'
import type { PersonSummary } from '../tree/trees.ts'

/**
 * Lien « même personne » entre les fiches de deux arbres. Chacune garde ses données : rien n'est copié ni réuni.
 * Ce qui rapproche deux fiches est la règle des doublons, core/merge/duplicates.ts.
 */

export const LINK_STATES = ['same', 'different'] as const
export type LinkState = (typeof LINK_STATES)[number]

/** Une personne de l'arbre, et la fiche d'un autre arbre. */
export interface PersonLink {
  personId: number
  other: PersonSummary & { treeId: number }
}
/** Liens d'un arbre, avec les seules fiches que l'utilisateur voit des deux côtés. */
export interface TreeLinks {
  same: PersonLink[]
  /** Jugées différentes. Vide pour un invité. */
  different: PersonLink[]
}

export interface LinkChange {
  personId: number
  otherTreeId: number
  otherId: number
  /** null : ni l'un ni l'autre, à comparer de nouveau. */
  state: LinkState | null
}
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
export function readLinkChange({ personId, otherTreeId, otherId, state }: Record<string, unknown>): LinkChange | undefined {
  const known = state === null ? null : LINK_STATES.find((one) => one === state)
  return isId(personId) && isId(otherTreeId) && isId(otherId) && known !== undefined ? { personId, otherTreeId, otherId, state: known } : undefined
}

/** Deux arbres mis côte à côte. Les numéros des fiches ne se répètent jamais d'un arbre à l'autre ; le rang des lieux, si. */
function* joinTrees(own: TreeIndex, other: TreeIndex): Generator<undefined, TreeIndex> {
  const rankOf = new Map(own.places.map((place, rank) => [searchKey(place), rank]))
  const places = [...own.places]
  const moved = other.places.map((place) => {
    const known = rankOf.get(searchKey(place))
    return known ?? places.push(place) - 1
  })
  const people = [...own.people]
  const personOf = new Map<number, CompactPerson>()
  for (const [rank, person] of [...own.people, ...other.people].entries()) {
    if (rank % 500 === 0) yield
    const { birth } = person
    const isMoved = rank >= own.people.length && birth?.place !== undefined
    const placed = isMoved ? { ...person, birth: { ...birth, place: moved[birth.place!]! } } : person
    if (rank >= own.people.length) people.push(placed)
    personOf.set(person.id, placed)
  }
  yield
  return {
    ...own, people, personOf, places, positions: {}, marks: {},
    parentFamilies: new Map([...own.parentFamilies, ...other.parentFamilies]), unions: new Map([...own.unions, ...other.unions]),
  }
}

/** Fiches de deux arbres qui parlent peut-être de la même personne, par petits pas. `linked` : celles déjà reliées, chacune dans l'ordre qu'on veut. */
export function* stepMatches(own: TreeIndex, other: TreeIndex, linked: readonly Pair[]): Generator<undefined, Duplicate[]> {
  const same = new Map(linked.flatMap(([a, b]): Pair[] => {
    const [mine, theirs] = own.personOf.has(a) ? [a, b] : [b, a]
    return own.personOf.has(mine) && other.personOf.has(theirs) ? [[theirs, mine]] : []
  }))
  const joined = yield* joinTrees(own, other)
  return yield* stepDuplicates(joined, { isOwn: (id) => own.personOf.has(id), same })
}
export const findMatches = (...args: Parameters<typeof stepMatches>): Duplicate[] => runSteps(stepMatches(...args))
