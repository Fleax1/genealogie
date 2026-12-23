import { jdnToGregorian } from '../dates/calendars.ts'
import type { CompactFamily } from '../tree/compact.ts'
import { LIFE_YEARS, YEAR } from '../research/missing.ts'
import { centuryOf, childrenByBlood, completedYears, type Facts, type Moment, type Selection, type Sex } from './statistics.ts'

/** Statistiques sur les familles : enfants, naissances, mortalité, veuvages. Mêmes règles que core/statistics/statistics.ts. */

export interface Couple {
  family: CompactFamily
  /** Conjoints à montrer : ni masqués, ni écartés par « Ancêtres directs ». */
  ids: number[]
  /** Enfants par le sang, sans ceux qui sont masqués. */
  children: number[]
  /** Un enfant est masqué : rien ne se calcule sur l'ensemble des enfants. */
  hasHiddenChild: boolean
  /** Siècle du mariage, sinon de la première naissance connue. */
  century?: number | undefined
}

/** Couples et parents seuls dont l'un au moins est dans la sélection, chacun une fois. */
export function couplesOf({ facts, people, isKept }: Selection): Couple[] {
  const { tree, moment, of } = facts
  const seen = new Set<CompactFamily>()
  return people.flatMap(({ id }) => (tree.unions.get(id) ?? []).flatMap((family): Couple[] => {
    if (seen.has(family)) return []
    seen.add(family)
    const children = childrenByBlood(tree, family).filter((child) => !family.partners.includes(child))
    const days = children.flatMap((child) => (of.has(child) ? (moment(tree.personOf.get(child)?.birth)?.day ?? []) : []))
    const day = moment(family.marriage)?.day ?? (days.length > 0 ? Math.min(...days) : undefined)
    return [{
      family, ids: [...new Set(family.partners)].filter(isKept), children: children.filter((child) => of.has(child)),
      hasHiddenChild: family.children.some((child) => !of.has(child)), century: day === undefined ? undefined : centuryOf(day),
    }]
  }))
}

/** Couples avec enfants, et couples dont le fichier ne cite aucun enfant. */
export function childrenStatistics(couples: readonly Couple[]): { parents: Couple[]; childless: Couple[] } {
  const visible = couples.filter(({ hasHiddenChild }) => !hasHiddenChild)
  return {
    parents: visible.filter(({ children }) => children.length > 0),
    // Une fiche de famille réduite à une seule personne ne prouve pas un couple.
    childless: visible.filter(({ family }) => family.children.length === 0 && (family.partners.length > 1 || family.marriage)),
  }
}

// Intervalle entre naissances

/** En dessous, ce sont des jumeaux : une seule naissance. */
const TWIN_DAYS = 30
/** Entre des jumeaux et ce nombre de mois, l'une des deux dates est fausse. */
const SHORTEST_MONTHS = 6

export interface IntervalStatistics {
  samples: { ids: readonly number[]; months: number }[]
  /** Couples dont un intervalle au moins est incertain : une date manque ou n'est pas au jour près. */
  vague: (readonly number[])[]
  odd: (readonly number[])[]
}

function completedMonths(from: number, to: number): number {
  const [start, end] = [jdnToGregorian(from), jdnToGregorian(to)]
  return (end.year - start.year) * 12 + end.month - start.month - (end.day < start.day ? 1 : 0)
}

/** Mois entre deux naissances qui se suivent dans un même couple. */
export function birthIntervals({ tree, moment }: Facts, couples: readonly Couple[]): IntervalStatistics {
  const result: IntervalStatistics = { samples: [], vague: [], odd: [] }
  for (const { ids, children, hasHiddenChild } of couples) {
    if (hasHiddenChild || children.length < 2) continue
    const births = children.map((child) => moment(tree.personOf.get(child)?.birth))
    const exact = births.filter((birth): birth is Moment => birth?.isExact === true).sort((a, b) => a.day - b.day)
    const others = births.filter((birth) => !birth?.isExact)
    let [isVague, isOdd] = [exact.length < 2, false]
    exact.slice(1).forEach((next, rank) => {
      const last = exact[rank]!
      if (next.day - last.day < TWIN_DAYS) return
      // Un enfant mal daté a pu naître entre les deux.
      if (others.some((other) => !other || (other.min < next.day && other.max > last.day))) return void (isVague = true)
      const months = completedMonths(last.day, next.day)
      if (months < SHORTEST_MONTHS) isOdd = true
      else result.samples.push({ ids, months })
    })
    if (isVague) result.vague.push(ids)
    if (isOdd) result.odd.push(ids)
  }
  return result
}

// Mortalité des enfants

/** Avant 1 an, de 1 à 4 ans, de 5 à 14 ans, 15 ans ou plus. */
export const FATES = ['infant', 'child', 'youth', 'adult'] as const
export type Fate = (typeof FATES)[number]
const FATE_AGES = [1, 5, 15]

/** Ce qu'est devenue une personne à 15 ans. undefined si le fichier ne permet pas de le savoir. `today` est un jour julien. */
export function fateOf({ tree, moment }: Facts, id: number, today: number): Fate | undefined {
  const { birth, death } = tree.personOf.get(id)!
  const [born, died] = [moment(birth), moment(death)]
  if (born && died && died.max >= born.min) {
    const fateAt = (age: number) => FATES[FATE_AGES.filter((limit) => age >= limit).length]!
    const [youngest, oldest] = [died.min <= born.max ? 0 : completedYears(born.max, died.min), completedYears(born.min, died.max)]
    if (fateAt(youngest) === fateAt(oldest)) return fateAt(youngest)
  }
  // Un conjoint ou un enfant prouve l'âge adulte, même sans décès daté.
  if ((tree.unions.get(id) ?? []).some(({ partners, children, marriage }) => partners.length > 1 || children.length > 0 || marriage)) return 'adult'
  const isLiving = !death && born && today - born.min < LIFE_YEARS * YEAR && completedYears(born.max, today) >= FATE_AGES.at(-1)!
  return isLiving ? 'adult' : undefined
}

// Veuvages et remariages

export interface Widowhood {
  id: number
  sex: Sex
  /** Le nouveau mariage est postérieur au décès du conjoint. « unsure » : une autre union existe, sans date sûre. */
  remarried: 'yes' | 'no' | 'unsure'
  /** Années révolues entre le décès et le mariage suivant, si les deux sont au jour près. */
  delay?: number
}
export interface UnionStatistics {
  /** Personnes qui ont survécu à un conjoint, chacune une fois. */
  widowed: Widowhood[]
  /** Personnes avec plusieurs conjoints connus, et leur nombre. */
  several: { id: number; count: number }[]
}

export function unionStatistics({ facts, people, isKept }: Selection): UnionStatistics {
  const { tree, moment } = facts
  const result: UnionStatistics = { widowed: [], several: [] }
  for (const { id, sex } of people) {
    const unions = (tree.unions.get(id) ?? []).flatMap((family) => {
      const partner = family.partners.find((one) => one !== id)
      return partner !== undefined && isKept(partner) && !family.isUnmarried ? [{ family, partner, wed: moment(family.marriage) }] : []
    })
    const partners = new Set(unions.map(({ partner }) => partner))
    if (partners.size > 1) result.several.push({ id, count: partners.size })

    const died = moment(tree.personOf.get(id)!.death)
    const losses = unions.flatMap(({ partner }) => {
      const lost = moment(tree.personOf.get(partner)!.death)
      if (!lost) return []
      const others = unions.filter((one) => one.partner !== partner)
      const next = others.filter(({ wed }) => wed && wed.min >= lost.max).sort((a, b) => a.wed!.day - b.wed!.day)[0]?.wed
      if (!next && !(died && died.min > lost.max)) return []
      const remarried = next ? 'yes' as const : others.some(({ wed }) => !wed || wed.max > lost.min) ? 'unsure' as const : 'no' as const
      return [{ id, sex, remarried, ...(next?.isExact && lost.isExact && { delay: completedYears(lost.day, next.day) }) }]
    })
    const own = losses.find(({ remarried }) => remarried === 'yes') ?? losses.find(({ remarried }) => remarried === 'unsure') ?? losses[0]
    if (own) result.widowed.push(own)
  }
  return result
}
