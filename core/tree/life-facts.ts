import { filiationsOf } from './ancestors.ts'
import type { CompactEvent, CompactFamily, CompactSign, TreeIndex } from './compact.ts'
import { formatDate } from '../dates/date-format.ts'
import { parseDate } from '../dates/dates.ts'
import { eventLabel, roleLabel } from '../text/labels.ts'

/** Faits datés d'une personne, avec leurs bornes. La période probable et les contrôles de cohérence partent des mêmes. */

/** Limites retenues. Les âges minimaux sont ceux du mariage dans l'ancien droit. */
export const MIN_AGE = { F: 12, M: 14 }
export const MAX_PARENT_AGE = { F: 50, M: 70 }
/** Un enfant peut naître après la mort de son père. */
export const PREGNANCY_DAYS = 300
/** Un baptême suit la naissance, une inhumation suit le décès. */
const RITE_DELAY_DAYS = 30

export interface Span {
  /** Jours juliens. */
  min: number | null
  max: number | null
  /** Prête à afficher. */
  readonly date: string
}
/** Écrite seulement si un écran la montre : sur un grand arbre, la plupart ne servent qu'à comparer. */
const spanOf = (raw: string, min: number | null, max: number | null): Span => ({ min, max, get date() { return formatDate(raw) } })

/** Fait qui montre la personne en vie. */
export interface LifeFact {
  /** « Son mariage avec », suivi de `personIds`. */
  label: string
  personIds: readonly number[]
  span: Span
  tag: string
  /** Texte GEDCOM de la date. */
  raw: string
  /** Fiche qui porte l'événement, si ce n'est pas celle de la personne. */
  recordId?: number
}

export type Facts = ReturnType<typeof factsOf>
/** `ignoresAfter` : « après 1820 » n'est qu'une borne basse, exclue des contrôles de cohérence. */
export function factsOf(tree: TreeIndex, { ignoresAfter = false } = {}) {
  const { personOf } = tree
  const spans = new Map<string, Span | null>()
  function read(event: Pick<CompactEvent, 'date'> | undefined): Span | undefined {
    if (!event?.date) return undefined
    let span = spans.get(event.date)
    if (span === undefined) {
      const parsed = parseDate(event.date)
      span = parsed && !(ignoresAfter && parsed.kind === 'after') ? spanOf(event.date, parsed.min, parsed.max) : null
      spans.set(event.date, span)
    }
    return span ?? undefined
  }
  /** Naissance ou décès lui-même, quand la date est celle du baptême ou de l'inhumation. */
  function readLife(event: CompactEvent | undefined): Span | undefined {
    const span = read(event)
    return span && event?.tag && span.min !== null ? spanOf(event.date!, span.min - RITE_DELAY_DAYS, span.max) : span
  }
  const sexOf = (id: number) => (personOf.get(id)?.sex === 'M' ? 'M' : personOf.get(id)?.sex === 'F' ? 'F' : undefined)
  const partnerOf = (family: CompactFamily, id: number) => family.partners.filter((one) => one !== id)
  /** Enfants par le sang, avec certitude. */
  const isKnownChild = (family: CompactFamily, child: number) => filiationsOf(tree, child).some((one) => one.family === family && one.kind === 'known')

  let families: Map<number, CompactFamily> | undefined
  function familyOf(id: number): CompactFamily | undefined {
    families ??= new Map([...tree.unions.values()].flat().map((family) => [family.id, family]))
    return families.get(id)
  }
  /** Personnes dont c'est l'événement. */
  const hostsOf = ({ of }: CompactSign): readonly number[] => (of === undefined ? [] : personOf.has(of) ? [of] : (familyOf(of)?.partners ?? []))

  return {
    read,
    bornOf: (id: number | undefined) => readLife(personOf.get(id!)?.birth),
    diedOf: (id: number | undefined) => readLife(personOf.get(id!)?.death),
    birthName: (id: number) => eventLabel(personOf.get(id)?.birth?.tag ?? 'BIRT'),
    deathName: (id: number) => eventLabel(personOf.get(id)?.death?.tag ?? 'DEAT'),
    sexOf,
    childWord: (id: number) => ({ M: 'son fils', F: 'sa fille', U: 'son enfant' })[sexOf(id) ?? 'U'],
    partnerOf,
    isKnownChild,
    childrenOf: (id: number) => (tree.unions.get(id) ?? []).flatMap((family) => family.children.filter((child) => child !== id && isKnownChild(family, child))),
    hostsOf,
    /** Faits qui montrent la personne en vie, avec leur date. */
    lifeOf(id: number): LifeFact[] {
      const weddings = (tree.unions.get(id) ?? []).map((family) =>
        ({ label: 'Son mariage avec', personIds: partnerOf(family, id), span: read(family.marriage), tag: 'MARR', raw: family.marriage?.date ?? '', recordId: family.id }))
      const signs = (personOf.get(id)?.signs ?? []).map((sign) => {
        const { tag, role, date, of } = sign
        const personIds = hostsOf(sign)
        return {
          label: role ? `${roleLabel(role)} : ${eventLabel(tag).toLowerCase()}${personIds.length > 0 ? ' de' : ''}` : eventLabel(tag),
          personIds, span: read(sign), tag, raw: date, ...(of !== undefined && { recordId: of }),
        }
      })
      return [...weddings, ...signs].flatMap(({ span, label, ...fact }) =>
        span ? [{ ...fact, span, label: fact.personIds.length > 0 ? label : label.replace(/ (avec|de)$/, '') }] : [])
    },
  }
}
