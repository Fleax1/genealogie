import { parentageOf } from './ancestors.ts'
import { gregorianToJdn, jdnToGregorian } from '../dates/calendars.ts'
import type { CompactFamily, TreeIndex } from './compact.ts'
import { shiftYears } from '../dates/dates.ts'
import { eventLabel } from '../text/labels.ts'
import { factsOf, type Facts, MAX_PARENT_AGE, MIN_AGE, PREGNANCY_DAYS, type Span } from './life-facts.ts'
import { LIFE_YEARS, weakestUnion, type Statuses } from '../research/missing.ts'
import { displayName } from '../text/names.ts'

/**
 * Période probable : entre quelles dates chercher une naissance, un mariage ou un décès mal daté. Seule règle de l'appli.
 * Elle part uniquement des dates écrites dans le fichier, jamais d'une autre période probable ni du texte d'une note.
 * Chaque borne garde l'indice qui la donne.
 */

export const PERIOD_FIELDS = ['birth', 'marriage', 'death'] as const
export type PeriodField = (typeof PERIOD_FIELDS)[number]

/** Le divorce a existé en France de 1792 à 1816, puis depuis 1884. En dehors, se remarier prouve un veuvage. */
const DIVORCE_START = gregorianToJdn(1792, 9, 20)
const DIVORCE_END = gregorianToJdn(1816, 5, 8)
const DIVORCE_RETURN = gregorianToJdn(1884, 7, 27)

export interface Clue {
  /** Jour julien de la borne. */
  day: number
  /** « Naissance de sa fille » */
  label: string
  personIds: readonly number[]
  /** Date de l'indice, prête à afficher. */
  date?: string
  /** Règle qui sépare la date de l'indice et la borne. */
  rule?: string
}

export interface Period {
  /** « entre 1812 et 1820 » */
  text: string
  from?: Clue
  to?: Clue
}
export type Periods = Readonly<Partial<Record<PeriodField, Period>>>

type Side = 'from' | 'to'
interface Bound extends Clue {
  side: Side
  /** Habitude plutôt que certitude : ignorée si elle contredit le reste. */
  isUsual?: boolean
  /** Ne suffit pas à annoncer une période : « entre sa naissance et ses 100 ans » n'aide personne. */
  isWeak?: boolean
}
type Bounds = (Bound | undefined)[]
/** Date du fichier, et bornes données par les proches et les autres faits. */
interface Limits {
  own: Span | undefined
  bounds: Bounds
}

const yearOf = (day: number) => jdnToGregorian(day).year

function periodText(from: number | undefined, to: number | undefined): string {
  if (from === undefined) return `en ${yearOf(to!)} ou avant`
  if (to === undefined) return `en ${yearOf(from)} ou après`
  return yearOf(from) === yearOf(to) ? `en ${yearOf(from)}` : `entre ${yearOf(from)} et ${yearOf(to)}`
}

type Best = Partial<Record<Side, Clue>>
const isTighter = (best: Best, { side, day }: Bound) => (side === 'from' ? day > (best.from?.day ?? -Infinity) : day < (best.to?.day ?? Infinity))
function keep(best: Best, { side, day, label, personIds, date, rule }: Bound) {
  best[side] = { day, label, personIds, ...(date && { date }), ...(rule && { rule }) }
}
/** Bornes certaines les plus serrées. Elles se contredisent quand la première dépasse la seconde. */
function certain(own: Span | undefined, known: readonly Bound[]): Best {
  const best: Best = {}
  if (own) {
    const clue = { label: 'Date du fichier', personIds: [], date: own.date }
    if (own.min !== null) best.from = { ...clue, day: own.min }
    if (own.max !== null) best.to = { ...clue, day: own.max }
  }
  for (const bound of known) if (!bound.isUsual && isTighter(best, bound)) keep(best, bound)
  return best
}

/** Garde les bornes les plus serrées. undefined si elles se contredisent ou n'apprennent rien de plus que le fichier. */
function narrow({ own, bounds }: Limits): Period | undefined {
  const known = bounds.filter((bound) => bound !== undefined)
  if (!known.some(({ isWeak }) => !isWeak)) return undefined
  const best = certain(own, known)
  if (best.from && best.to && best.from.day > best.to.day) return undefined
  for (const bound of known) {
    const isPossible = bound.side === 'from' ? bound.day <= (best.to?.day ?? Infinity) : bound.day >= (best.from?.day ?? -Infinity)
    if (bound.isUsual && isPossible && isTighter(best, bound)) keep(best, bound)
  }
  const text = periodText(best.from?.day, best.to?.day)
  const isNew = !own || text !== periodText(own.min ?? undefined, own.max ?? undefined)
  return isNew ? { text, ...best } : undefined
}

/** Périodes d'une personne, pour les seules informations manquantes ou imprécises. `today` est un jour julien. */
export function searchPeriods(tree: TreeIndex, today: number): (id: number, statuses: Statuses) => Periods {
  const { birth, death, marriage } = limitsIn(tree, today, factsOf(tree))
  const compute = {
    birth, death,
    marriage: (id: number) => {
      const family = weakestUnion(tree, id)
      return family && marriage(id, family)
    },
  }
  return (id, statuses) =>
    Object.fromEntries(PERIOD_FIELDS.flatMap((field) => {
      const { state } = statuses[field]
      const limits = state === 'missing' || state === 'vague' ? compute[field](id) : undefined
      const period = limits && narrow(limits)
      return period ? [[field, period]] : []
    }))
}

/** Deux faits certains entre lesquels aucune date n'est possible. */
export interface Clash {
  from: Clue
  to: Clue
}
/** Contradictions sur les seuls événements sans date : quand il y en a une, core/research/checks.ts la compare directement à chaque fait. */
export function searchClashes(tree: TreeIndex, today: number, facts: Facts) {
  const { birth, death, marriage } = limitsIn(tree, today, facts)
  const clashOf = ({ bounds }: Limits): Clash | undefined => {
    const { from, to } = certain(undefined, bounds.filter((bound) => bound !== undefined))
    return from && to && from.day > to.day ? { from, to } : undefined
  }
  return {
    birth: (id: number) => (facts.bornOf(id) ? undefined : clashOf(birth(id))),
    death: (id: number) => (facts.diedOf(id) ? undefined : clashOf(death(id))),
    /** Vu depuis `id`, l'un des conjoints. */
    marriage: (id: number, family: CompactFamily) => (facts.read(family.marriage) ? undefined : clashOf(marriage(id, family))),
  }
}

/** Bornes de chaque événement d'une personne. */
function limitsIn(tree: TreeIndex, today: number, facts: Facts) {
  const { personOf } = tree
  const { read, bornOf, diedOf, birthName, deathName, sexOf, childWord, partnerOf, isKnownChild, childrenOf, hostsOf, lifeOf } = facts
  /** Limites de la personne. Sexe inconnu : les plus larges des deux. */
  const minAge = (id: number) => MIN_AGE[sexOf(id) ?? 'F']
  const maxParentAge = (id: number) => MAX_PARENT_AGE[sexOf(id) ?? 'M']

  function at(side: Side, day: number | null | undefined, span: Span | undefined, label: string, personIds: readonly number[], more: Partial<Bound> = {}): Bound | undefined {
    return day == null || !span ? undefined : { side, day, label, personIds, date: span.date, ...more }
  }
  const later = (day: number | null | undefined, years: number) => (day == null ? undefined : shiftYears(day, years))

  function birth(id: number): Limits {
    const died = diedOf(id)
    const bounds: Bounds = [
      at('to', died?.max, died, 'Son décès', [], { isWeak: true }),
      at('from', later(died?.min, -LIFE_YEARS), died, 'Son décès', [], { rule: `${LIFE_YEARS} ans au plus`, isUsual: true, isWeak: true }),
      ...lifeOf(id).map(({ label, personIds, span }) => at('to', span.max, span, label, personIds)),
      ...(tree.unions.get(id) ?? []).map((family) => {
        const wed = read(family.marriage)
        return at('to', later(wed?.max, -minAge(id)), wed, partnerOf(family, id).length > 0 ? 'Son mariage avec' : 'Son mariage', partnerOf(family, id), { rule: `${minAge(id)} ans au moins au mariage` })
      }),
      ...childrenOf(id).flatMap((child) => {
        const born = bornOf(child)
        const label = `${birthName(child)} de ${childWord(child)}`
        return [
          at('to', later(born?.max, -minAge(id)), born, label, [child], { rule: `${minAge(id)} ans au moins à la naissance d’un enfant` }),
          at('from', later(born?.min, -maxParentAge(id)), born, label, [child], { rule: `rarement plus de ${maxParentAge(id)} ans à la naissance d’un enfant`, isUsual: true }),
        ]
      }),
    ]
    const parentage = parentageOf(tree, id)
    if (parentage && !parentage.isAdoptive && !parentage.isUncertain) {
      const { father, mother, family } = parentage
      const wed = read(family.marriage)
      for (const parent of [mother, father]) {
        if (parent === undefined || parent === id) continue
        const word = parent === mother ? 'sa mère' : 'son père'
        const [born, gone] = [bornOf(parent), diedOf(parent)]
        const isFather = sexOf(parent) !== 'F'
        bounds.push(
          at('from', later(born?.min, minAge(parent)), born, `${birthName(parent)} de ${word}`, [parent], { rule: `${minAge(parent)} ans au moins à la naissance d’un enfant` }),
          at('to', later(born?.max, maxParentAge(parent)), born, `${birthName(parent)} de ${word}`, [parent], { rule: `rarement plus de ${maxParentAge(parent)} ans à la naissance d’un enfant`, isUsual: true }),
          at('to', gone?.max == null ? undefined : gone.max + (isFather ? PREGNANCY_DAYS : 0), gone, `${deathName(parent)} de ${word}`, [parent], isFather ? { rule: 'naissance possible jusqu’à 300 jours après' } : {}),
        )
      }
      bounds.push(at('from', wed?.min, wed, 'Mariage de ses parents', family.partners, { rule: 'les enfants naissent le plus souvent après', isUsual: true }))
    }
    return { own: bornOf(id), bounds }
  }

  /** Le conjoint s'est remarié à une époque sans divorce : la personne était morte. */
  function remarriages(id: number): Bounds {
    return (tree.unions.get(id) ?? []).flatMap((family) => {
      const first = read(family.marriage)
      if (first?.min == null || first.max === null) return []
      return partnerOf(family, id).flatMap((partner) =>
        (tree.unions.get(partner) ?? []).map((other) => {
          const next = read(other.marriage)
          if (other === family || next?.min == null || next.max === null || next.min <= first.max!) return undefined
          const isDivorceOut = next.max < DIVORCE_START || (first.min! > DIVORCE_END && next.max < DIVORCE_RETURN)
          return isDivorceOut ? at('to', next.max, next, 'Remariage de', [partner], { rule: 'le divorce n’existait pas' }) : undefined
        }))
    })
  }

  function death(id: number): Limits {
    const born = bornOf(id)
    const limit = later(born?.max, LIFE_YEARS)
    return { own: diedOf(id), bounds: [
      at('from', born?.min, born, 'Sa naissance', [], { isWeak: true }),
      at('to', limit !== undefined && limit <= today ? limit : undefined, born, 'Sa naissance', [], { rule: `${LIFE_YEARS} ans au plus`, isUsual: true, isWeak: true }),
      ...lifeOf(id).map(({ label, personIds, span }) => at('from', span.min, span, label, personIds)),
      ...childrenOf(id).map((child) => {
        const birth = bornOf(child)
        const isMother = sexOf(id) === 'F'
        return at('from', birth?.min == null ? undefined : birth.min - (isMother ? 0 : PREGNANCY_DAYS), birth, `${birthName(child)} de ${childWord(child)}`, [child], isMother ? {} : { rule: 'le père a pu mourir pendant la grossesse' })
      }),
      ...remarriages(id),
      ...(personOf.get(id)?.deathSigns ?? []).map((sign) => {
        const [span, personIds] = [read(sign), hostsOf(sign)]
        return at('to', span?.max, span, `Déjà décédé : ${eventLabel(sign.tag).toLowerCase()}${personIds.length > 0 ? ' de' : ''}`, personIds)
      }),
    ] }
  }

  function marriage(id: number, family: CompactFamily): Limits {
    return { own: read(family.marriage), bounds: [
      ...family.partners.flatMap((partner) => {
        const [born, died] = [bornOf(partner), diedOf(partner)]
        const isSelf = partner === id
        const who = isSelf ? [] : [partner]
        return [
          at('from', later(born?.min, minAge(partner)), born, isSelf ? 'Sa naissance' : `${birthName(partner)} de`, who, { rule: `${minAge(partner)} ans au moins au mariage` }),
          at('to', died?.max, died, isSelf ? 'Son décès' : `${deathName(partner)} de`, who),
        ]
      }),
      ...family.children.filter((child) => isKnownChild(family, child)).map((child) => {
        const born = bornOf(child)
        return at('to', born?.max, born, `${birthName(child)} de leur enfant`, [child], { rule: 'le mariage précède le plus souvent les enfants', isUsual: true })
      }),
    ] }
  }

  return { birth, death, marriage }
}

/** Un indice en une ligne : « Naissance de sa fille Rose Témoin, 4 mai 1804 (12 ans au moins…) ». */
export const clueText = ({ personOf }: Pick<TreeIndex, 'personOf'>, { label, personIds, date, rule }: Clue): string =>
  `${[[label, personIds.map((id) => displayName(personOf.get(id))).join(' et ')].filter(Boolean).join(' '), date].filter(Boolean).join(', ')}${rule ? ` (${rule})` : ''}`
