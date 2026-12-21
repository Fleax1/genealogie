/** Générateur d'arbres fictifs. La même graine donne toujours le même arbre. */

export interface TreeOptions {
  individuals: number
  version?: '7.0' | '5.5.1'
  seed?: number
}

export interface GeneratedTree {
  gedcom: string
  /** Fichiers cités par l'arbre, à joindre dans un .gdz. */
  mediaFiles: string[]
  expected: {
    individuals: number
    families: number
    sources: number
    media: number
    dates: number
    lines: number
  }
}

const FIRST_NAMES = {
  M: ['Jean', 'Pierre', 'Louis', 'François', 'Étienne', 'Mathurin', 'Noël', 'René', 'Joseph', 'Anselme'],
  F: ['Marie', 'Jeanne', 'Anne', 'Françoise', 'Hélène', 'Perrine', 'Zoé', 'Adélaïde', 'Rose', 'Cécile'],
}
const SURNAMES = ['Exemplaire', 'Fictif', 'Modèle', 'Spécimen', 'Témoin', 'Inventé', 'Prétexte', 'Gabarit']
const PLACES = ['Villefictive', 'Saint-Exemple', 'Bourg-Modèle', 'L’Épreuve', 'Testigny']
const JOBS = ['journalier', 'laboureur', 'fileuse', 'tisserand', 'meunier', 'couturière']
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const REPUBLICAN = ['VEND', 'BRUM', 'FRIM', 'NIVO', 'PLUV', 'VENT', 'GERM', 'FLOR', 'PRAI', 'MESS', 'THER', 'FRUC']

const FAMILIES_PER_SOURCE = 50
const GENERATION_YEARS = 28

function randomizer(seed: number) {
  let state = seed
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
  const integer = (max: number) => Math.floor(next() * max)
  return { chance: (odds: number) => next() < odds, integer, pick: <T>(list: readonly T[]) => list[integer(list.length)]! }
}

interface Person {
  sex: 'M' | 'F'
  surname: string
  birth: number
  childOf?: number
  spouseIn?: number
}

export function generateTree({ individuals, version = '7.0', seed = 1 }: TreeOptions): GeneratedTree {
  const { chance, integer, pick } = randomizer(seed)
  const isVersion7 = version === '7.0'
  const people: Person[] = []
  const families: { husband: number; wife: number; children: number[]; year: number }[] = []

  // Chaque couple a des enfants, qui se marient ensuite entre eux ou avec un nouveau venu.
  const add = (person: Person) => people.push(person) - 1
  const marry = (husband: number, wife: number) => {
    const year = Math.max(people[husband]!.birth, people[wife]!.birth) + 24
    families.push({ husband, wife, children: [], year })
    people[husband]!.spouseIn = people[wife]!.spouseIn = families.length - 1
  }
  const founder = (sex: 'M' | 'F', birth: number) => add({ sex, surname: pick(SURNAMES), birth })

  let nextFamily = 0
  while (people.length < individuals) {
    if (nextFamily === families.length) {
      if (individuals - people.length < 2) founder('M', 1650)
      else marry(founder('M', 1650), founder('F', 1652))
      continue
    }
    const index = nextFamily++
    const family = families[index]!
    const size = 1 + integer(5)
    for (let rank = 0; rank < size && people.length < individuals; rank++) {
      const sex = chance(0.5) ? 'M' : 'F'
      const child = add({ sex, surname: people[family.husband]!.surname, birth: family.year + rank * 2, childOf: index })
      family.children.push(child)
      if (family.year > 1650 + 8 * GENERATION_YEARS || !chance(0.75) || people.length >= individuals) continue
      const spouseSex = sex === 'M' ? 'F' : 'M'
      const spouse = founder(spouseSex, people[child]!.birth + integer(4))
      if (sex === 'M') marry(child, spouse)
      else marry(spouse, child)
    }
  }

  const lines: string[] = []
  const expected = { individuals: people.length, families: families.length, sources: 0, media: 0, dates: 0, lines: 0 }
  const push = (...items: string[]) => lines.push(...items)

  const dateOf = (year: number) => {
    expected.dates++
    if (year >= 1794 && year <= 1804 && chance(0.5)) {
      const calendar = isVersion7 ? 'FRENCH_R' : '@#DFRENCH R@'
      return `${calendar} ${1 + integer(30)} ${pick(REPUBLICAN)} ${year - 1791}`
    }
    if (chance(0.1)) return `ABT ${year}`
    if (chance(0.03)) return `BET ${year} AND ${year + 3}`
    if (chance(0.02)) return `AFT ${year}`
    return `${1 + integer(28)} ${pick(MONTHS)} ${year}`
  }
  const event = (tag: string, year: number, source: number) => {
    push(`1 ${tag}`, `2 DATE ${dateOf(year)}`, `2 PLAC ${pick(PLACES)}, Département-Test, France`)
    if (chance(0.4)) push(`2 SOUR @S${source}@`, `3 PAGE vue ${1 + integer(300)}`)
  }

  push('0 HEAD', '1 GEDC', `2 VERS ${version}`)
  if (!isVersion7) push('2 FORM LINEAGE-LINKED', '1 CHAR UTF-8')
  push('1 SOUR ARBRE_FICTIF', '2 VERS 1')

  const sourceOf = (family = 0) => 1 + Math.floor(family / FAMILIES_PER_SOURCE)
  const deathYear = (person: Person) => person.birth + 1 + integer(85)
  people.forEach((person, index) => {
    const given = `${pick(FIRST_NAMES[person.sex])} ${pick(FIRST_NAMES[person.sex])}`
    const source = sourceOf(person.childOf)
    push(`0 @I${index + 1}@ INDI`, `1 NAME ${given} /${person.surname}/`)
    push(`2 GIVN ${given}`, `2 SURN ${person.surname}`, `1 SEX ${person.sex}`)
    event('BIRT', person.birth, source)
    if (person.birth < 1920 && chance(0.8)) event('DEAT', deathYear(person), source)
    if (chance(0.3)) push(`1 OCCU ${pick(JOBS)}`)
    if (chance(0.05)) push('1 NOTE Personne inventée pour les tests.', '2 CONT Aucune donnée réelle.')
    if (person.childOf !== undefined) push(`1 FAMC @F${person.childOf + 1}@`)
    if (person.spouseIn !== undefined) push(`1 FAMS @F${person.spouseIn + 1}@`)
  })
  families.forEach((family, index) => {
    push(`0 @F${index + 1}@ FAM`, `1 HUSB @I${family.husband + 1}@`, `1 WIFE @I${family.wife + 1}@`)
    for (const child of family.children) push(`1 CHIL @I${child + 1}@`)
    event('MARR', family.year, sourceOf(index))
  })

  const mediaFiles: string[] = []
  expected.sources = expected.media = sourceOf(Math.max(families.length - 1, 0))
  for (let source = 1; source <= expected.sources; source++) {
    const file = `actes/registre-${source}.jpg`
    mediaFiles.push(file)
    push(`0 @S${source}@ SOUR`, `1 TITL Registre fictif ${source}`, `1 OBJE @O${source}@`)
    push(`0 @O${source}@ OBJE`, `1 FILE ${file}`, `2 FORM ${isVersion7 ? 'image/jpeg' : 'jpg'}`)
  }
  push('0 TRLR')
  expected.lines = lines.length
  return { gedcom: `${lines.join('\n')}\n`, mediaFiles, expected }
}
