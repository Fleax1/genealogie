import type { CompactPerson } from './compact.ts'
import { keepCedilla, phoneticKey } from '../text/phonetic.ts'
import { searchKey } from '../text/text.ts'

export type SearchablePerson = Pick<CompactPerson, 'id' | 'given' | 'surname' | 'sex' | 'life' | 'otherNames' | 'isHidden' | 'portrait'>

/** Chaque mot différent n'est rangé qu'une fois : un arbre a bien moins de mots que de personnes. */
interface Word {
  text: string
  sound: string
  /** Rangs des personnes qui portent ce mot. */
  people: number[]
}

export interface SearchIndex {
  people: readonly SearchablePerson[]
  words: readonly Word[]
  /** Place de chaque personne dans l'ordre alphabétique. */
  order: Uint32Array
}

export interface SearchResult {
  person: SearchablePerson
  /** Vrai si un mot n'est trouvé que par sa prononciation. */
  isClose: boolean
  /** Écart avec les mots cherchés : plus il est petit, plus le nom est proche. */
  gap: number
}

/** Écart entre un mot cherché et un mot du nom, du meilleur au moins bon. */
const EXACT = 1
const START = 2
const INSIDE = 3
const SOUND = 4
const SOUND_PENALTY = 1e6
/** En dessous, un mot cherché donne trop de rapprochements au hasard. */
const MIN_LOOSE_LENGTH = 3

/** Une personne masquée n'est ni trouvée ni listée : elle n'apparaît qu'à sa place dans les arbres. */
export function buildSearchIndex(everyone: readonly SearchablePerson[]): SearchIndex {
  const steps = searchIndexSteps(everyone)
  for (;;) {
    const { done, value } = steps.next()
    if (done) return value
  }
}

/** Le même index, une personne à la fois : l'appelant peut rendre la main à l'écran entre deux. */
export function* searchIndexSteps(everyone: readonly SearchablePerson[]): Generator<undefined, SearchIndex> {
  const people = everyone.filter(({ isHidden }) => !isHidden)
  const words = new Map<string, Word>()
  const keyOf = ({ given, surname, otherNames = [] }: SearchablePerson, rank: number) => {
    const add = (text: string, sound: string) => {
      const known = words.get(text)
      if (!known) words.set(text, { text, sound: phoneticKey(sound), people: [rank] })
      else if (known.people.at(-1) !== rank) known.people.push(rank)
    }
    const addAll = (text: string) => {
      const texts = searchKey(text).split(' ')
      const sounds = searchKey(keepCedilla(text)).split(' ')
      texts.forEach((word, position) => word && add(word, sounds[position] ?? word))
      return [texts, sounds] as const
    }
    addAll(given)
    otherNames.forEach(addAll)
    // « Le Fèvre » se trouve aussi en cherchant « Lefèvre ».
    const [texts, sounds] = addAll(surname)
    if (texts.length > 1) add(texts.join(''), sounds.join(''))
    return `${texts.join(' ') || '\uffff'} ${searchKey(given)}`
  }
  const keys: string[] = []
  for (const person of people) {
    keys.push(keyOf(person, keys.length))
    yield
  }
  const sorted = Uint32Array.from(keys.keys()).sort((a, b) => (keys[a]! < keys[b]! ? -1 : keys[a]! > keys[b]! ? 1 : a - b))
  const order = new Uint32Array(people.length)
  sorted.forEach((rank, place) => {
    order[rank] = place
  })
  return { people, words: [...words.values()], order }
}

/** Toutes les personnes, par nom puis par prénom. Celles qui n'ont pas de nom sont à la fin. */
export function listByName({ people, order }: SearchIndex, isKept?: (id: number) => boolean): SearchablePerson[] {
  const list = new Array<SearchablePerson>(people.length)
  people.forEach((person, rank) => {
    list[order[rank]!] = person
  })
  return isKept ? list.filter(({ id }) => isKept(id)) : list
}

/** Où commence chaque lettre dans une liste de listByName. « # » réunit ce qui n'a pas de nom de famille. */
export function lettersOf(people: readonly Pick<SearchablePerson, 'surname'>[]): { letter: string; at: number }[] {
  const letters: { letter: string; at: number }[] = []
  people.forEach(({ surname }, at) => {
    const letter = letterOf(surname)
    if (letters.at(-1)?.letter !== letter) letters.push({ letter, at })
  })
  return letters
}
export const letterOf = (surname: string): string => searchKey(surname).charAt(0).toUpperCase() || '#'

function gap(word: Word, query: string, sound: string): number {
  if (word.text === query) return EXACT
  if (word.text.startsWith(query)) return START
  if (query.length < MIN_LOOSE_LENGTH) return 0
  if (word.text.includes(query)) return INSIDE
  return word.sound === sound ? SOUND : 0
}

/** Personnes dont le nom contient tous les mots cherchés, de la plus proche à la plus lointaine. `isKept` est le filtre actif. */
export function searchPeople(
  { people, words, order }: SearchIndex,
  query: string,
  limit: number,
  isKept?: (id: number) => boolean,
): { results: SearchResult[]; total: number } {
  const queries = searchKey(query).split(' ').filter(Boolean)
  if (queries.length === 0) {
    const kept = isKept ? people.filter(({ id }) => isKept(id)) : people
    return { results: kept.slice(0, limit).map((person) => ({ person, isClose: false, gap: 0 })), total: kept.length }
  }
  const sounds = searchKey(keepCedilla(query)).split(' ').filter(Boolean)
  // Pour chaque personne : somme des écarts, 0 si un mot manque.
  const sums = new Uint16Array(people.length).fill(1)
  const close = new Uint8Array(people.length)
  queries.forEach((text, position) => {
    const sound = phoneticKey(sounds[position] ?? text)
    const best = new Uint8Array(people.length)
    for (const word of words) {
      const found = gap(word, text, sound)
      if (found === 0) continue
      for (const rank of word.people) if (best[rank] === 0 || best[rank]! > found) best[rank] = found
    }
    for (let rank = 0; rank < best.length; rank++) {
      sums[rank] = best[rank] === 0 || sums[rank] === 0 ? 0 : sums[rank]! + best[rank]!
      if (best[rank] === SOUND) close[rank] = 1
    }
  })
  // Un rapprochement par le son passe après tous les autres.
  const gapOf = (rank: number) => sums[rank]! + close[rank]! * SOUND_PENALTY
  const matches: number[] = []
  sums.forEach((sum, rank) => {
    if (sum > 0 && (!isKept || isKept(people[rank]!.id))) matches.push(rank)
  })
  matches.sort((a, b) => gapOf(a) - gapOf(b) || order[a]! - order[b]!)
  return {
    results: matches.slice(0, limit).map((rank) => ({ person: people[rank]!, isClose: close[rank] === 1, gap: gapOf(rank) })),
    total: matches.length,
  }
}
