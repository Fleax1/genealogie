import { filiationsOf, parentageOf } from './ancestors.ts'
import { gregorianToJdn, jdnToGregorian } from './calendars.ts'
import type { CompactEvent, CompactFamily, CompactSign, TreeIndex } from './compact.ts'
import { formatDate } from './date-format.ts'
import { parseDate, shiftYears, type ParsedDate } from './dates.ts'
import { eventLabel, roleLabel } from './labels.ts'
import { LIFE_YEARS, weakestUnion, type Statuses } from './missing.ts'
import { displayName } from './names.ts'

/**
 * Période probable : entre quelles dates chercher une naissance, un mariage ou un décès mal daté. Seule règle de l'appli.
 * Elle part uniquement des dates écrites dans le fichier, jamais d'une autre période probable ni du texte d'une note.
 * Chaque borne garde l'indice qui la donne.
 */

export const PERIOD_FIELDS = ['birth', 'marriage', 'death'] as const
export type PeriodField = (typeof PERIOD_FIELDS)[number]

/** Limites retenues. Les âges minimaux sont ceux du mariage dans l'ancien droit. */
const MIN_AGE = { F: 12, M: 14 }
const MAX_PARENT_AGE = { F: 50, M: 70 }
/** Un enfant peut naître après la mort de son père. */
const PREGNANCY_DAYS = 300
/** Un baptême suit la naissance, une inhumation suit le décès. */
const RITE_DELAY_DAYS = 30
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

interface Span {
  min: number | null
  max: number | null
  date: string
}

const yearOf = (day: number) => jdnToGregorian(day).year

function periodText(from: number | undefined, to: number | undefined): string {
  if (from === undefined) return `en ${yearOf(to!)} ou avant`
  if (to === undefined) return `en ${yearOf(from)} ou après`
  return yearOf(from) === yearOf(to) ? `en ${yearOf(from)}` : `entre ${yearOf(from)} et ${yearOf(to)}`
}

/** Garde les bornes les plus serrées. undefined si elles se contredisent ou n'apprennent rien de plus que le fichier. */
function narrow(own: Span | undefined, bounds: Bounds): Period | undefined {
  const known = bounds.filter((bound) => bound !== undefined)
  if (!known.some(({ isWeak }) => !isWeak)) return undefined
  const best: Partial<Record<Side, Clue>> = {}
  if (own) {
    const clue = { label: 'Date du fichier', personIds: [], date: own.date }
    if (own.min !== null) best.from = { ...clue, day: own.min }
    if (own.max !== null) best.to = { ...clue, day: own.max }
  }
  const isTighter = ({ side, day }: Bound) => (side === 'from' ? day > (best.from?.day ?? -Infinity) : day < (best.to?.day ?? Infinity))
  const keep = ({ side, day, label, personIds, date, rule }: Bound) => {
    best[side] = { day, label, personIds, ...(date && { date }), ...(rule && { rule }) }
  }
  for (const bound of known) if (!bound.isUsual && isTighter(bound)) keep(bound)
  if (best.from && best.to && best.from.day > best.to.day) return undefined
  for (const bound of known) {
    const isPossible = bound.side === 'from' ? bound.day <= (best.to?.day ?? Infinity) : bound.day >= (best.from?.day ?? -Infinity)
    if (bound.isUsual && isPossible && isTighter(bound)) keep(bound)
  }
  const text = periodText(best.from?.day, best.to?.day)
  const isNew = !own || text !== periodText(own.min ?? undefined, own.max ?? undefined)
  return isNew ? { text, ...best } : undefined
}

/** Périodes d'une personne, pour les seules informations manquantes ou imprécises. `today` est un jour julien. */
export function searchPeriods(tree: TreeIndex, today: number): (id: number, statuses: Statuses) => Periods {
  const { personOf } = tree
  const dates = new Map<string, ParsedDate | null>()
  function read(event: Pick<CompactEvent, 'date'> | undefined): Span | undefined {
    if (!event?.date) return undefined
    let parsed = dates.get(event.date)
    if (parsed === undefined) dates.set(event.date, (parsed = parseDate(event.date)))
    return parsed ? { min: parsed.min, max: parsed.max, date: formatDate(event.date) } : undefined
  }
  /** Naissance ou décès lui-même, quand la date est celle du baptême ou de l'inhumation. */
  function readLife(event: CompactEvent | undefined): Span | undefined {
    const span = read(event)
    return span && event?.tag && span.min !== null ? { ...span, min: span.min - RITE_DELAY_DAYS } : span
  }
  const bornOf = (id: number | undefined) => readLife(personOf.get(id!)?.birth)
  const diedOf = (id: number | undefined) => readLife(personOf.get(id!)?.death)
  const birthName = (id: number) => eventLabel(personOf.get(id)?.birth?.tag ?? 'BIRT')
  const deathName = (id: number) => eventLabel(personOf.get(id)?.death?.tag ?? 'DEAT')
  const sexOf = (id: number) => (personOf.get(id)?.sex === 'M' ? 'M' : personOf.get(id)?.sex === 'F' ? 'F' : undefined)
  const childWord = (id: number) => ({ M: 'son fils', F: 'sa fille', U: 'son enfant' })[sexOf(id) ?? 'U']
  /** Limites de la personne. Sexe inconnu : les plus larges des deux. */
  const minAge = (id: number) => MIN_AGE[sexOf(id) ?? 'F']
  const maxParentAge = (id: number) => MAX_PARENT_AGE[sexOf(id) ?? 'M']

  function at(side: Side, day: number | null | undefined, span: Span | undefined, label: string, personIds: readonly number[], more: Partial<Bound> = {}): Bound | undefined {
    return day == null || !span ? undefined : { side, day, label, personIds, date: span.date, ...more }
  }
  const later = (day: number | null | undefined, years: number) => (day == null ? undefined : shiftYears(day, years))

  /** Enfants par le sang, avec certitude. */
  const childrenOf = (id: number) =>
    (tree.unions.get(id) ?? []).flatMap((family) =>
      family.children.filter((child) => child !== id && filiationsOf(tree, child).some((one) => one.family === family && one.kind === 'known')))
  const partnerOf = (family: CompactFamily, id: number) => family.partners.filter((one) => one !== id)

  /** Faits qui montrent la personne en vie, avec leur date. */
  function lifeOf(id: number): { label: string; personIds: readonly number[]; span: Span }[] {
    const weddings = (tree.unions.get(id) ?? []).map((family) => ({ label: 'Son mariage avec', personIds: partnerOf(family, id), span: read(family.marriage) }))
    const signs = (personOf.get(id)?.signs ?? []).map((sign) => {
      const { tag, role } = sign
      const personIds = hostsOf(sign)
      return { label: role ? `${roleLabel(role)} : ${eventLabel(tag).toLowerCase()}${personIds.length > 0 ? ' de' : ''}` : eventLabel(tag), personIds, span: read(sign) }
    })
    return [...weddings, ...signs].flatMap(({ label, personIds, span }) =>
      span ? [{ label: personIds.length > 0 ? label : label.replace(/ (avec|de)$/, ''), personIds, span }] : [])
  }
  /** Personnes dont c'est l'événement. */
  const hostsOf = ({ of }: CompactSign): readonly number[] => (of === undefined ? [] : tree.personOf.has(of) ? [of] : (familyOf(of)?.partners ?? []))
  let families: Map<number, CompactFamily> | undefined
  function familyOf(id: number): CompactFamily | undefined {
    families ??= new Map([...tree.unions.values()].flat().map((family) => [family.id, family]))
    return families.get(id)
  }

  function birthPeriod(id: number): Period | undefined {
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
    return narrow(bornOf(id), bounds)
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

  function deathPeriod(id: number): Period | undefined {
    const born = bornOf(id)
    const limit = later(born?.max, LIFE_YEARS)
    return narrow(diedOf(id), [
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
    ])
  }

  function marriagePeriod(id: number): Period | undefined {
    const family = weakestUnion(tree, id)
    if (!family) return undefined
    return narrow(read(family.marriage), [
      ...family.partners.flatMap((partner) => {
        const [born, died] = [bornOf(partner), diedOf(partner)]
        const isSelf = partner === id
        const who = isSelf ? [] : [partner]
        return [
          at('from', later(born?.min, minAge(partner)), born, isSelf ? 'Sa naissance' : `${birthName(partner)} de`, who, { rule: `${minAge(partner)} ans au moins au mariage` }),
          at('to', died?.max, died, isSelf ? 'Son décès' : `${deathName(partner)} de`, who),
        ]
      }),
      ...family.children.filter((child) => filiationsOf(tree, child).some((one) => one.family === family && one.kind === 'known')).map((child) => {
        const born = bornOf(child)
        return at('to', born?.max, born, `${birthName(child)} de leur enfant`, [child], { rule: 'le mariage précède le plus souvent les enfants', isUsual: true })
      }),
    ])
  }

  const compute = { birth: birthPeriod, marriage: marriagePeriod, death: deathPeriod }
  return (id, statuses) =>
    Object.fromEntries(PERIOD_FIELDS.flatMap((field) => {
      const { state } = statuses[field]
      const period = state === 'missing' || state === 'vague' ? compute[field](id) : undefined
      return period ? [[field, period]] : []
    }))
}

/** Un indice en une ligne : « Naissance de sa fille Rose Témoin, 4 mai 1804 (12 ans au moins…) ». */
export const clueText = ({ personOf }: Pick<TreeIndex, 'personOf'>, { label, personIds, date, rule }: Clue): string =>
  `${[[label, personIds.map((id) => displayName(personOf.get(id))).join(' et ')].filter(Boolean).join(' '), date].filter(Boolean).join(', ')}${rule ? ` (${rule})` : ''}`
