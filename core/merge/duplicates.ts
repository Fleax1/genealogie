import type { Ancestors } from '../tree/ancestors.ts'
import { BIRTH_TAGS } from '../tree/life-events.ts'
import type { CompactEvent, CompactPerson, TreeIndex } from '../tree/compact.ts'
import { parseDate } from '../dates/dates.ts'
import { keepCedilla, phoneticKey } from '../text/phonetic.ts'
import { searchKey } from '../text/text.ts'

/**
 * Fiches qui parlent peut-être de la même personne. Seule règle de l'appli. Un nom commun ne suffit jamais : il faut une date
 * précise ou un proche en commun, et rien qui se contredise. Rien n'est fusionné ici : voir core/merge/merge-people.ts.
 */

/** Deux personnes, le plus petit numéro d'abord. */
export type Pair = readonly [number, number]
export interface Duplicate {
  key: string
  personIds: Pair
  /** Presque sûrement la même personne. Sinon, à regarder. */
  isLikely: boolean
  score: number
  /** Ce qui les rapproche, prêt à afficher. */
  reasons: string[]
  /** Ce qui les sépare. */
  gaps: string[]
  /** Paires de leurs parents, à regarder avant. */
  parents: string[]
}

export const pairOf = (a: number, b: number): Pair => (a < b ? [a, b] : [b, a])
export const keyOfPair = ([a, b]: Pair) => `${a}-${b}`
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
/** undefined si ce ne sont pas deux personnes différentes. */
export function readPair(value: unknown): Pair | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined
  const [a, b] = value as unknown[]
  return isId(a) && isId(b) && a !== b ? pairOf(a, b) : undefined
}

const LIKELY = 4
const POSSIBLE = 3
/** Écart toléré entre deux dates qui disent la même chose, en jours. */
const CLOSE_DAYS = 366
/** Avec le même conjoint ou le même enfant, une date mal lue reste possible. */
const LOOSE_DAYS = 5 * 366
/** Au-delà, une date est trop vague pour rapprocher deux homonymes. */
const NARROW_DAYS = 3 * 366

interface Name {
  given: readonly string[]
  surname: string
  /** Sans la prononciation : « Lefèvre » et « Lefebvre » diffèrent. */
  text: string
}
interface Range { min: number; max: number; isExact: boolean }
interface Profile {
  person: CompactPerson
  name: Name
  birth: Range | undefined
  death: Range | undefined
  parents: readonly number[]
  partners: readonly number[]
  children: readonly number[]
}
type Kinship = 'parents' | 'partners' | 'children'

const isSubset = (a: readonly string[], b: readonly string[]) => a.every((word) => b.includes(word))
/** « same » : même prononciation. « close » : un prénom en moins. « partial » : un nom de famille ou un prénom inconnu. */
type NameMatch = 'same' | 'close' | 'partial' | undefined
function compareNames(a: Name, b: Name): NameMatch {
  if (a.surname !== '' && b.surname !== '' && a.surname !== b.surname) return undefined
  const isKnown = a.given.length > 0 && b.given.length > 0
  if (isKnown && !isSubset(a.given, b.given) && !isSubset(b.given, a.given)) return undefined
  if (!isKnown || a.surname === '' || b.surname === '') return isKnown || (a.surname !== '' && b.surname !== '') ? 'partial' : undefined
  return a.given.length === b.given.length ? 'same' : 'close'
}

/** Jours qui séparent deux dates. 0 si elles peuvent dire la même chose. */
const gapOf = (a: Range | undefined, b: Range | undefined) => (a && b ? Math.max(0, a.min - b.max, b.min - a.max) : 0)
const isNarrow = (a: Range | undefined): a is Range => a !== undefined && a.max - a.min <= NARROW_DAYS

/** Années que couvre une date assez précise. Deux dates qui se recoupent en ont une en commun. */
const yearsOf = (a: Range | undefined) => {
  if (!isNarrow(a)) return []
  const [first, last] = [a.min, a.max].map((day) => Math.floor(day / 366)) as [number, number]
  return Array.from({ length: last - first + 1 }, (_, index) => first + index)
}

/** Toutes les paires d'un arbre, sans ordre particulier. */
export const findDuplicates = (tree: TreeIndex): Duplicate[] => runSteps(stepDuplicates(tree))
/** Mène un calcul jusqu'au bout, d'une traite. */
export function runSteps<Result>(steps: Iterator<unknown, Result>): Result {
  for (;;) {
    const { done, value } = steps.next()
    if (done) return value
  }
}
/** Pour comparer deux arbres mis côte à côte : voir core/merge/same-person.ts. */
export interface Across {
  /** Le premier des deux arbres. */
  isOwn: (id: number) => boolean
  /** Fiches déjà reliées : de l'autre arbre vers le premier. Elles comptent pour une seule personne. */
  same: ReadonlyMap<number, number>
}
/** Le même calcul, par petits pas : sur un grand arbre, l'écran reste libre entre deux. Avec `across`, seulement d'un arbre à l'autre. */
export function* stepDuplicates(tree: TreeIndex, across?: Across): Generator<undefined, Duplicate[]> {
  const { personOf, parentFamilies, unions } = tree
  const linked = new Set(across ? [...across.same].flat() : [])
  /** Une personne reliée est la même des deux côtés. */
  const meet = (ids: readonly number[]) => [...new Set(across ? ids.map((id) => across.same.get(id) ?? id) : ids)]
  const sounds = new Map<string, string>()
  const soundOf = (word: string) => {
    let sound = sounds.get(word)
    if (sound === undefined) sounds.set(word, (sound = phoneticKey(word)))
    return sound
  }
  const wordsOf = (text: string) => searchKey(keepCedilla(text)).split(' ').filter(Boolean)
  const nameOf = ({ given, surname }: CompactPerson): Name => ({
    given: [...new Set(wordsOf(given).map(soundOf))],
    // « Le Fèvre » et « Lefèvre » sont le même nom.
    surname: soundOf(wordsOf(surname).join('')),
    text: searchKey(`${given} ${surname}`),
  })
  /** « Après 1820 » n'a pas de borne haute : trop vague pour rapprocher deux personnes, elle peut encore les séparer. */
  const rangeOf = (event: CompactEvent | undefined): Range | undefined => {
    const parsed = event?.date ? parseDate(event.date) : null
    if (!parsed) return undefined
    return { min: parsed.min ?? -Infinity, max: parsed.max ?? Infinity, isExact: parsed.kind === 'exact' && parsed.min === parsed.max }
  }

  const profiles = new Map<number, Profile>()
  for (const [rank, person] of tree.people.entries()) {
    if (rank % 50 === 0) yield
    if (person.isHidden) continue
    const { id } = person
    const [asChild, asPartner] = [parentFamilies.get(id) ?? [], unions.get(id) ?? []]
    profiles.set(id, {
      person, name: nameOf(person), birth: rangeOf(person.birth), death: rangeOf(person.death),
      parents: meet(asChild.flatMap(({ partners }) => partners)),
      partners: meet(asPartner.flatMap(({ partners }) => partners.filter((one) => one !== id))),
      children: meet(asPartner.flatMap(({ children }) => children)),
    })
  }

  // 1. Paires à comparer : même nom avec un indice en commun, ou deux proches de la même personne.
  const differ = (a: Profile, b: Profile) => {
    const [x, y] = [a.person.sex, b.person.sex]
    return (x === 'M' && y === 'F') || (x === 'F' && y === 'M')
  }
  /** Sexe, vies ou noms incompatibles, ou un couple : rien d'autre n'y changera rien. */
  const isExcluded = (a: Profile, b: Profile) =>
    differ(a, b) || gapOf(a.birth, b.birth) > LOOSE_DAYS || gapOf(a.death, b.death) > LOOSE_DAYS
    // Une vie finie avant le début de l'autre.
    || (a.death !== undefined && b.birth !== undefined && a.death.max < b.birth.min) || (b.death !== undefined && a.birth !== undefined && b.death.max < a.birth.min)
    || a.partners.includes(b.person.id) || !compareNames(a.name, b.name)
  /** Seules les paires possibles sont retenues : une liste de toutes les autres figerait l'écran d'un très grand arbre. */
  const candidates = new Map<string, Pair>()
  const offer = (one: number, other: number) => {
    if (across && (across.isOwn(one) === across.isOwn(other) || linked.has(one) || linked.has(other))) return
    const [a, b] = [profiles.get(one), profiles.get(other)]
    if (one === other || !a || !b || isExcluded(a, b)) return
    const pair = pairOf(one, other)
    candidates.set(keyOfPair(pair), pair)
  }
  const crowds = new Map<string, number[]>()
  let ranked = 0
  for (const [id, { name: { given, surname } }] of profiles) {
    if (ranked++ % 200 === 0) yield
    if (surname === '') continue
    for (const word of given) {
      const key = `${word} ${surname}`
      const crowd = crowds.get(key)
      if (crowd) crowd.push(id)
      else crowds.set(key, [id])
    }
  }
  const nameKey = (id: number) => {
    const name = profiles.get(id)?.name
    return name && name.given.length > 0 ? `${name.given[0]} ${name.surname}` : undefined
  }
  for (const crowd of crowds.values()) {
    if (crowd.length < 2) continue
    const clues = new Map<string, number[]>()
    for (const id of crowd) {
      yield
      const { birth, death, parents, partners, children } = profiles.get(id)!
      const [bornIn, diedIn] = [yearsOf(birth), yearsOf(death)]
      const place = profiles.get(id)!.person.birth?.place
      // Une année seule ne suffit pas à rapprocher deux homonymes : elle ne compte qu'avec un lieu ou une autre date.
      const own = [
        ...(birth?.isExact ? [`né ${birth.min}`] : []),
        ...(death?.isExact ? [`mort ${death.min}`] : []),
        ...(place === undefined ? [] : bornIn.map((year) => `né ${year} à ${place}`)),
        ...bornIn.flatMap((from) => diedIn.map((to) => `de ${from} à ${to}`)),
        ...([['p', parents], ['c', partners], ['e', children]] as const).flatMap(([label, list]) => list.flatMap((one) => {
          const key = nameKey(one)
          return key === undefined ? [] : [`${label} ${key}`]
        })),
      ]
      for (const clue of new Set(own)) {
        const others = clues.get(clue)
        if (!others) {
          clues.set(clue, [id])
          continue
        }
        for (const other of others) offer(other, id)
        others.push(id)
      }
    }
  }
  /** Les proches d'une même personne se comparent entre eux, même si un nom manque. */
  const offerAll = (list: readonly number[]) => {
    for (const [rank, a] of list.entries()) for (const b of list.slice(rank + 1)) offer(a, b)
  }
  for (const [rank, { parents, partners, children }] of [...profiles.values()].entries()) {
    if (rank % 50 === 0) yield
    if (parents.length > 1) offerAll(parents)
    if (partners.length > 1) offerAll(partners)
    if (children.length > 1) offerAll(children)
  }
  for (const [theirs, mine] of across?.same ?? []) {
    yield
    const [a, b] = [profiles.get(mine), profiles.get(theirs)]
    if (a && b) for (const kind of ['parents', 'partners', 'children'] as const) offerAll([...a[kind], ...b[kind]])
  }

  // 2. Comparaison.
  const isAbove = (id: number, from: number) => {
    const [seen, next] = [new Set([from]), [from]]
    for (let one = next.pop(); one !== undefined; one = next.pop()) {
      for (const parent of profiles.get(one)?.parents ?? []) {
        if (parent === id) return true
        if (!seen.has(parent)) next.push(parent)
        seen.add(parent)
      }
    }
    return false
  }
  const isKin = ({ person: { id: a } }: Profile, { person: { id: b } }: Profile) => isAbove(a, b) || isAbove(b, a)
  /** « same » : un proche est la même fiche des deux côtés. « alike » : du même nom. « clash » : connus, et tous différents. */
  const compareKin = (a: Profile, b: Profile, kind: Kinship): 'same' | 'alike' | 'clash' | undefined => {
    const [ours, theirs] = [a[kind], b[kind]]
    if (ours.some((one) => theirs.includes(one))) return 'same'
    const known = (list: readonly number[]) => list.flatMap((one) => profiles.get(one) ?? [])
    const [left, right] = [known(ours), known(theirs)]
    if (left.some((one) => right.some((other) => ['same', 'close'].includes(compareNames(one.name, other.name) ?? '') && !differ(one, other) && !isKin(one, other)))) return 'alike'
    return left.length > 0 && right.length > 0 && !left.some((one) => right.some((other) => compareNames(one.name, other.name))) ? 'clash' : undefined
  }
  /** Un père et un père, une mère et une mère : deux noms sans rapport disent deux familles. */
  const parentsClash = (a: Profile, b: Profile) => ['M', 'F'].some((sex) => {
    const own = (one: Profile) => one.parents.flatMap((id) => (personOf.get(id)?.sex === sex ? (profiles.get(id) ?? []) : []))
    const [left, right] = [own(a), own(b)]
    return left.length > 0 && right.length > 0 && !left.some((one) => right.some((other) => compareNames(one.name, other.name)))
  })

  const found: Duplicate[] = []
  let count = 0
  for (const [key, personIds] of candidates) {
    if (count++ % 5 === 0) yield
    const [a, b] = personIds.map((id) => profiles.get(id)!) as [Profile, Profile]
    const named = compareNames(a.name, b.name)
    const kin = { parents: compareKin(a, b, 'parents'), partners: compareKin(a, b, 'partners'), children: compareKin(a, b, 'children') }
    // Un enfant du même nom, mais d'un autre couple, ne dit rien.
    if (kin.children === 'alike' && kin.partners === 'clash') kin.children = undefined
    const isShared = (kind: Kinship) => kin[kind] === 'same' || kin[kind] === 'alike'
    const hasOwnFamily = isShared('partners') || isShared('children')
    if (named === 'partial' && !Object.values(kin).includes('same')) continue
    if ((kin.parents === 'clash' || parentsClash(a, b)) && kin.parents !== 'same' && !hasOwnFamily) continue
    const [births, deaths] = [gapOf(a.birth, b.birth), gapOf(a.death, b.death)]
    const most = isShared('partners') || kin.children === 'same' ? LOOSE_DAYS : CLOSE_DAYS
    if (births > most || deaths > most) continue
    // Un cadet reçoit souvent le prénom d'un aîné mort, parfois dans l'année.
    if (births > 0 && isShared('parents') && !hasOwnFamily) continue

    const [reasons, gaps] = [[named === 'same' && a.name.text === b.name.text ? 'Même nom' : 'Noms proches'], [] as string[]]
    let score = named === 'same' ? 0 : -1
    const add = (points: number, reason: string) => {
      score += points
      reasons.push(reason)
    }
    const compareDates = (one: Range | undefined, other: Range | undefined, gap: number, words: { day: string; year: string; gap: string }) => {
      if (gap > 0) gaps.push(words.gap)
      else if (one?.isExact && other?.isExact) add(4, words.day)
      else if (isNarrow(one) && isNarrow(other)) add(2, words.year)
    }
    // « Nés le » vaut pour une naissance. Un baptême peut suivre de quelques jours : les mots restent justes à l'année.
    const isBirth = [a, b].every(({ person: { birth } }) => (birth?.tag ?? BIRTH_TAGS[0]) === BIRTH_TAGS[0])
    const isWoman = [a, b].some(({ person: { sex } }) => sex === 'F')
    const e = isWoman ? 'e' : ''
    compareDates(a.birth, b.birth, births, { day: isBirth ? `Né${e}s le même jour` : 'Même date de naissance ou de baptême', year: `Né${e}s la même année`, gap: 'Dates de naissance différentes' })
    if (a.person.birth?.place !== undefined && a.person.birth.place === b.person.birth?.place) add(1, `Né${e}s au même endroit`)
    compareDates(a.death, b.death, deaths, { day: 'Même date de décès', year: `Mort${e}s la même année`, gap: 'Dates de décès différentes' })
    if (kin.partners === 'same') add(4, 'Même conjoint')
    else if (kin.partners === 'alike') add(3, 'Conjoint du même nom')
    if (kin.children === 'same') add(4, 'Même enfant')
    else if (kin.children === 'alike') add(2, 'Enfant du même nom')
    if (kin.parents === 'same') add(3, 'Mêmes parents')
    else if (kin.parents === 'alike') add(2, 'Parent du même nom')
    else if (kin.parents === 'clash') {
      score -= 2
      gaps.push('Parents différents')
    }
    if (score < POSSIBLE || isKin(a, b)) continue
    found.push({
      key, personIds, isLikely: score >= LIKELY && gaps.length === 0, score, reasons, gaps,
      parents: a.parents.flatMap((one) => b.parents.flatMap((other) => (one === other ? [] : [keyOfPair(pairOf(one, other))]))),
    })
  }
  return found
}

/**
 * Les plus sûrs d'abord, puis les ancêtres directs du plus proche au plus lointain. Les parents d'une paire passent toujours
 * avant elle : une fois réunis, ils ne laissent qu'un couple à leurs enfants.
 */
export function sortDuplicates(list: readonly Duplicate[], ancestors?: Pick<Ancestors, 'numbers'>): Duplicate[] {
  const sosaOf = ({ personIds }: Duplicate) => {
    const known = personIds.flatMap((id) => ancestors?.numbers.get(id)?.[0] ?? [])
    return known.length > 0 ? known.reduce((least, one) => (one < least ? one : least)) : undefined
  }
  const ranked = list.map((one) => ({ one, sosa: sosaOf(one) })).sort((a, b) => {
    if (a.one.isLikely !== b.one.isLikely) return a.one.isLikely ? -1 : 1
    if (a.sosa !== b.sosa) return a.sosa === undefined ? 1 : b.sosa === undefined ? -1 : a.sosa < b.sosa ? -1 : 1
    return b.one.score - a.one.score || a.one.personIds[0] - b.one.personIds[0] || a.one.personIds[1] - b.one.personIds[1]
  }).map(({ one }) => one)

  const byKey = new Map(ranked.map((one) => [one.key, one]))
  const placed = new Set<Duplicate>()
  for (const start of ranked) {
    // Une pile plutôt qu'un appel récursif : une branche importée deux fois peut remonter très haut.
    const path = [start]
    const seen = new Set(path)
    while (path.length > 0) {
      const one = path.at(-1)!
      const next = placed.has(one) ? undefined : one.parents.flatMap((key) => byKey.get(key) ?? []).find((parent) => !placed.has(parent) && !seen.has(parent))
      if (next) {
        seen.add(next)
        path.push(next)
      } else {
        placed.add(one)
        path.pop()
      }
    }
  }
  return [...placed]
}

/** Sépare ce qui reste à regarder des paires que l'utilisateur a jugées différentes. */
export function splitDuplicates(list: readonly Duplicate[], distinct: readonly Pair[]): { open: Duplicate[]; distinct: Duplicate[] } {
  const known = new Set(distinct.map(keyOfPair))
  return { open: list.filter(({ key }) => !known.has(key)), distinct: list.filter(({ key }) => known.has(key)) }
}
export const concernsPair = ({ personIds }: Pick<Duplicate, 'personIds'>, isKept: (id: number) => boolean) => personIds.some(isKept)

/** Fiche qui reste d'abord, puis celle qui la rejoint : la racine, sinon celle qui a le plus de proches, sinon la plus ancienne. */
export function orderPair(tree: Pick<TreeIndex, 'parentFamilies' | 'unions'>, pair: Pair, rootId?: number): Pair {
  const linksOf = (id: number) => [tree.parentFamilies, tree.unions].flatMap((map) => map.get(id) ?? []).reduce((sum, { partners, children }) => sum + partners.length + children.length, 0)
  const [a, b] = pair
  if (rootId === a || rootId === b) return rootId === a ? [a, b] : [b, a]
  return linksOf(b) > linksOf(a) ? [b, a] : [a, b]
}
