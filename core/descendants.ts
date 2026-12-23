import { filiationsOf, parentageOf, type FiliationKind } from './ancestors.ts'
import { calendarSpan } from './calendars.ts'
import type { CompactEvent, CompactFamily, TreeIndex } from './compact.ts'
import { parseDate } from './dates.ts'
import { isDraftLink } from './drafts.ts'

/** Place d'une personne dans une descendance. */
export interface Descendant {
  id: number
  /** La personne de départ est la génération 1. */
  generation: number
  /** Numéro d'Aboville. Absent si la filiation n'est pas celle que suivent les numéros Sosa. Un enfant proposé porte une lettre : les autres gardent leur numéro. */
  number: string | undefined
  parent: Descendant | undefined
  filiation: FiliationKind
  /** Unions, de la plus ancienne à la plus récente. Vide si la descendance n'est pas développée ici. */
  unions: { family: CompactFamily; children: Descendant[] }[]
  /** Déjà rencontré sous ce numéro : sa descendance n'est pas répétée. */
  firstNumber?: string
}

export interface Descent {
  root: Descendant
  /** Génération par génération, puis par numéro. */
  places: Descendant[]
  generations: number
  /** Chaque descendant une fois, sans la personne de départ. */
  people: ReadonlySet<number>
  numbers: ReadonlyMap<number, readonly string[]>
}

/** Repère de classement, pas une date exacte : premier jour de la date écrite, sans la marge des dates approchées. */
export function momentOf(event: Pick<CompactEvent, 'date'> | undefined): number | undefined {
  const date = event?.date === undefined ? null : parseDate(event.date)
  return date ? calendarSpan(date.start.calendar, date.start.year, date.start.month, date.start.day)?.[0] : undefined
}

/** Du plus ancien au plus récent. Sans date, un élément reste derrière celui qu'il suit dans le fichier. */
function chronological<T>(list: readonly T[], moment: (one: T) => number | undefined): T[] {
  let last = -Infinity
  return list
    .map((one) => ({ one, at: (last = moment(one) ?? last) }))
    .toSorted((a, b) => (a.at === b.at ? 0 : a.at - b.at))
    .map(({ one }) => one)
}

/** Enfants d'une famille, par ordre de naissance. */
const childrenOf = ({ personOf }: TreeIndex, family: CompactFamily) =>
  chronological([...new Set(family.children)].filter((id) => personOf.has(id)), (id) => momentOf(personOf.get(id)!.birth))

/** A, B… Z, AA. */
const letterOf = (rank: number): string => (rank < 26 ? '' : letterOf(Math.floor(rank / 26) - 1)) + String.fromCharCode(65 + (rank % 26))

/**
 * Descendance complète, avec les numéros d'Aboville : 1 pour la personne de départ, 1.2 pour son deuxième enfant.
 * La numérotation continue d'une union à l'autre. Un descendant issu de plusieurs lignées n'est développé qu'une fois.
 */
export function descendantsOf(tree: TreeIndex, centerId: number): Descent | undefined {
  if (!tree.personOf.has(centerId)) return undefined
  const root: Descendant = { id: centerId, generation: 1, number: '1', parent: undefined, filiation: 'known', unions: [] }
  const numbers = new Map<number, string[]>()
  const people = new Set<number>()
  const isLoop = (id: number, from: Descendant) => {
    for (let one: Descendant | undefined = from; one; one = one.parent) if (one.id === id) return true
    return false
  }

  const places = [root]
  for (const place of places) {
    const { id, number, generation } = place
    if (place !== root) people.add(id)
    if (number === undefined) continue
    const known = numbers.get(id)
    if (known) {
      place.firstNumber = known[0]!
      known.push(number)
      continue
    }
    numbers.set(id, [number])

    const families = [...new Set(tree.unions.get(id))].map((family) => ({ family, children: childrenOf(tree, family) }))
    const ordered = chronological(families, ({ family, children }) =>
      momentOf(family.marriage) ?? children.map((child) => momentOf(tree.personOf.get(child)!.birth)).find((moment) => moment !== undefined))
    let [rank, letters] = [0, 0]
    const seen = new Set<number>()
    place.unions = ordered.map(({ family, children }) => ({
      family,
      children: children.flatMap((child): Descendant[] => {
        if (seen.has(child) || isLoop(child, place)) return []
        const parentage = parentageOf(tree, child)!
        const isFollowed = parentage.family === family && !parentage.isAdoptive
        // Le même couple enregistré deux fois : l'enfant reste dans la famille suivie.
        if (!isFollowed && !parentage.isAdoptive && families.some((one) => one.family === parentage.family)) return []
        seen.add(child)
        const { kind } = filiationsOf(tree, child).find((one) => one.family === family)!
        return [{ id: child, generation: generation + 1, number: isFollowed ? `${number}.${isDraftLink(tree, family.id, child) ? letterOf(letters++) : ++rank}` : undefined, parent: place, filiation: kind, unions: [] }]
      }),
    }))
    for (const { children } of place.unions) places.push(...children)
  }
  return { root, places, generations: places.at(-1)!.generation, people, numbers }
}

/** Places à dessiner : celles que le filtre garde, et celles qui y mènent. La personne de départ reste toujours. */
export function shownPlaces({ places, root }: Descent, isKept: (id: number) => boolean): ReadonlySet<Descendant> {
  const shown = new Set<Descendant>([root])
  // Des plus jeunes vers la personne de départ.
  for (const place of places.toReversed()) {
    if (!shown.has(place) && !isKept(place.id)) continue
    shown.add(place)
    if (place.parent) shown.add(place.parent)
  }
  return shown
}

/** Plus lointain ancêtre en remontant de père en père, ou par la mère quand le père est inconnu. */
export function firstForebear(tree: TreeIndex, id: number): number {
  const seen = new Set<number>()
  for (let current = id; ;) {
    seen.add(current)
    const parentage = parentageOf(tree, current)
    const next = parentage && !parentage.isAdoptive ? (parentage.father ?? parentage.mother) : undefined
    if (next === undefined || seen.has(next)) return current
    current = next
  }
}
