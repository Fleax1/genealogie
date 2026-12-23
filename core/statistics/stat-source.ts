import { directAncestors, type Ancestors, type Side } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import type { Statuses } from '../research/missing.ts'
import { plural } from '../text/numbers.ts'
import type { PlaceOf } from './place-statistics.ts'
import {
  ageStatistics, AGE_MEASURES, OTHERS, selectPeople, siblingsOf, UNKNOWN,
  type AgeMeasure, type AgeSample, type AgeStatistics, type Facts, type Handover, type JobAxis, type Selection, type Sex, type StatisticsFilter,
} from './statistics.ts'

/** Thèmes, réglages et mots des statistiques, communs à l'écran et au PDF. */

export const THEMES = ['jobs', 'ages', 'families', 'places', 'names', 'calendar', 'research'] as const
export type Theme = (typeof THEMES)[number]
export const THEME_LABELS: Record<Theme, string> = {
  jobs: 'Métiers', ages: 'Âges', families: 'Familles', places: 'Lieux', names: 'Noms', calendar: 'Calendrier', research: 'Recherche',
}

/** Personnes de la seconde sélection, avant ses filtres. « same » suit le bouton « Ancêtres directs », comme la première. */
export const SCOPES = ['same', 'all', 'direct', 'paternal', 'maternal'] as const
export type Scope = (typeof SCOPES)[number]
export const SCOPE_LABELS: Record<Scope, string> = { same: 'Mêmes personnes que A', all: 'Tout l’arbre', direct: 'Ancêtres directs', paternal: 'Côté paternel', maternal: 'Côté maternel' }
/** Tout ce qu'il faut pour calculer une statistique sur une sélection. */
export interface Source {
  tree: TreeIndex
  selection: Selection
  filter: StatisticsFilter
  ancestors: Ancestors | undefined
  /** Côté gardé, quand la sélection se limite aux ancêtres directs. */
  side: Side | undefined
  isAncestorsOnly: boolean
  statusesOf: (id: number) => Statuses
  /** Jour julien. */
  today: number
  axis: JobAxis
  /** Compter les dates imprécises dans les âges. */
  includesVague: boolean
  /** Position d'un lieu. undefined tant que les listes de communes ne sont pas lues. */
  placeOf?: PlaceOf | undefined
}

/** En dessous, une moyenne dit peu de chose : l'écran le signale. */
export const SMALL_COUNT = 10

const ROMAN = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const
export function centuryLabel(century: number): string {
  let [text, rest] = ['', century]
  for (const [value, sign] of ROMAN) for (; rest >= value; rest -= value) text += sign
  return `${text}${century === 1 ? 'er' : 'e'}`
}

export const SEX_LABELS: Record<Sex, string> = { M: 'Hommes', F: 'Femmes', U: 'Sexe non indiqué' }
const ELDER_LABELS: Record<Sex, string> = { M: 'Homme plus âgé', F: 'Femme plus âgée', U: 'Même âge ou sexe non indiqué' }
export const groupLabels = (measure: AgeMeasure) => (measure === 'gap' ? ELDER_LABELS : SEX_LABELS)
export const GROUPS: readonly Sex[] = ['M', 'F', 'U']

export const MEASURES: Record<AgeMeasure, { title: string; help: string }> = {
  death: { title: 'Âge au décès', help: 'Toutes les personnes dont le décès est connu.' },
  marriage: { title: 'Âge au premier mariage', help: 'Chaque personne une fois, à son premier mariage connu.' },
  'first-birth': { title: 'Âge à la première naissance', help: 'Âge du père ou de la mère à la naissance de l’aîné. Les adoptions ne comptent pas.' },
  gap: { title: 'Écart d’âge entre conjoints', help: 'Chaque couple une fois, marié ou non.' },
}
export const HANDOVER_LABELS: Record<Handover, string> = {
  'father-son': 'Du père au fils', 'father-daughter': 'Du père à la fille', 'mother-son': 'De la mère au fils', 'mother-daughter': 'De la mère à la fille',
}
export const EXCLUSIONS = ['vague', 'undated', 'odd'] as const
export type Exclusion = (typeof EXCLUSIONS)[number]
export const EXCLUSION_LABELS: Record<Exclusion, string> = { vague: 'date imprécise', undated: 'date manquante', odd: 'dates contradictoires' }

export const years = (value: number, digits = 0) => {
  const text = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: 1 }).format(value)
  return `${text} ${value < 2 ? 'an' : 'ans'}`
}

export function columnLabel(axis: JobAxis, key: string, facts: Facts): string {
  if (key === OTHERS) return 'Autres'
  if (key === UNKNOWN) return axis === 'century' ? 'Sans date' : 'Sans lieu'
  return axis === 'century' ? centuryLabel(Number(key)) : facts.communes.get(key)!
}

export const GRID_ROWS = 10
export const GRID_COLUMNS = 8

/** Liste ouverte par un clic. Elle est décrite dans l'adresse : revenir d'une fiche la retrouve. */
export type ListKey = (string | number)[]
export interface PeopleList {
  title: string
  noun: 'personne' | 'couple'
  entries: { ids: readonly number[]; note?: string }[]
}

/** Sélection à comparer à une première, avec ses propres filtres. Sans racine, seul « Tout l'arbre » a un sens. */
export function secondSource(first: Source, { scope, ...filter }: StatisticsFilter & { scope: Scope }): Source {
  const { ancestors, selection: { facts, isKept } } = first
  const own = { ...first, filter }
  if (scope === 'same') return { ...own, selection: selectPeople(facts, filter, isKept) }
  if (scope === 'all' || !ancestors) return { ...own, selection: selectPeople(facts, filter), side: undefined, isAncestorsOnly: false }
  const side = scope === 'direct' ? undefined : scope
  const kept = directAncestors(ancestors, { side })
  return { ...own, selection: selectPeople(facts, filter, (id) => kept.has(id)), side, isAncestorsOnly: true }
}

/** À lire avec l'âge au décès des ancêtres directs. */
export const LONGEVITY = 'Les ancêtres directs ont tous vécu assez longtemps pour avoir des enfants : cet âge est plus élevé que celui de leurs frères et sœurs.'

/** Longévité des frères et sœurs des ancêtres directs, avec les mêmes filtres. */
export function siblingSelection({ tree, selection, filter }: Source): Selection {
  const siblings = siblingsOf(tree, selection.facts.people.flatMap(({ id }) => (selection.isKept(id) ? [id] : [])))
  return selectPeople(selection.facts, filter, (id) => siblings.has(id))
}

/** Liste derrière un âge. undefined si l'adresse ne désigne rien. */
export function readAgeList([name, kind = '', value = '', group = '']: string[], source: Source): PeopleList | undefined {
  const measure = name as AgeMeasure
  if (!AGE_MEASURES.includes(measure)) return undefined
  const noun = measure === 'gap' ? 'couple' : 'personne'
  const isSiblings = kind === 'siblings'
  const statistics = ageStatistics(isSiblings ? siblingSelection(source) : source.selection, measure, source.includesVague)
  const { title } = MEASURES[measure]
  if (EXCLUSIONS.includes(kind as Exclusion)) {
    return { title: `${title} : ${EXCLUSION_LABELS[kind as Exclusion]}`, noun, entries: statistics[kind as Exclusion].map((ids) => ({ ids })) }
  }
  const samples = samplesIn(statistics, kind, value, group).toSorted((a, b) => a.years - b.years)
  const range = kind === 'bin' ? value.replace('-', ' à ') + ' ans' : isSiblings ? 'frères et sœurs' : kind === 'century' ? (value === 'none' ? 'non daté' : `${centuryLabel(Number(value))} siècle`) : ''
  const label = group && groupLabels(measure)[group as Sex]?.toLowerCase()
  return { title: [title, range, label].filter(Boolean).join(' · '), noun, entries: samples.map(({ ids, years: age }) => ({ ids, note: measure === 'gap' ? `${years(age)} d’écart` : years(age) })) }
}

/** « bin 20-29 », « century 19 » ou « all », pour un groupe ou pour tous. */
export function samplesIn({ samples }: AgeStatistics, kind: string, value: string, group: string): AgeSample[] {
  const [from = 0, to = 0] = value.split('-').map(Number)
  return samples.filter((sample) =>
    (!group || sample.group === group) &&
    (kind !== 'bin' || (sample.years >= from && sample.years <= to)) &&
    (kind !== 'century' || String(sample.century ?? 'none') === value))
}

export const peopleOrCouples = (measure: AgeMeasure, count: number) => plural(count, measure === 'gap' ? 'couple' : 'personne')
