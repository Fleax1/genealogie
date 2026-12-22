import type { Ref } from 'vue'
import type { Ancestors, Side } from '../../core/ancestors.ts'
import type { Statuses } from '../../core/missing.ts'
import type { PlaceOf } from '../../core/place-statistics.ts'
import {
  ageStatistics, AGE_MEASURES, OTHERS, readFacts, selectPeople, siblingsOf, UNKNOWN,
  type AgeMeasure, type AgeSample, type AgeStatistics, type Facts, type Handover, type JobAxis, type Selection, type Sex, type StatisticsFilter,
} from '../../core/statistics.ts'
import { isRecord, stored } from './stored.ts'
import type { LoadedTree } from './tree-data.ts'
import { plural } from './trees.ts'

export const THEMES = ['jobs', 'ages', 'families', 'places', 'names', 'calendar', 'research'] as const
export type Theme = (typeof THEMES)[number]

const known = new WeakMap<LoadedTree['personOf'], Facts>()
export function factsIn(tree: LoadedTree): Facts {
  let facts = known.get(tree.personOf)
  if (!facts) known.set(tree.personOf, (facts = readFacts(tree)))
  return facts
}

/** Réglages gardés par arbre : ils survivent à un aller-retour vers une fiche et à un rechargement. */
export interface StatisticsSettings extends StatisticsFilter {
  theme: Theme
}
const isFilter = (value: unknown): value is StatisticsFilter =>
  isRecord(value) && typeof value.place === 'string' && [undefined, 'M', 'F', 'U'].includes(value.sex as Sex) &&
  (value.century === undefined || value.century === 'none' || Number.isInteger(value.century))
const isSettings = (value: unknown): value is StatisticsSettings => isFilter(value) && THEMES.includes((value as StatisticsSettings).theme)
const settings = new Map<number, Ref<StatisticsSettings>>()
export function settingsOf(treeId: number) {
  let own = settings.get(treeId)
  if (!own) settings.set(treeId, (own = stored(`statistiques.${treeId}`, { theme: 'jobs', place: '' }, isSettings)))
  return own
}

/** Personnes de la seconde sélection, avant ses filtres. « same » suit le bouton « Ancêtres directs », comme la première. */
export const SCOPES = ['same', 'all', 'direct', 'paternal', 'maternal'] as const
export type Scope = (typeof SCOPES)[number]
export const SCOPE_LABELS: Record<Scope, string> = { same: 'Mêmes personnes que A', all: 'Tout l’arbre', direct: 'Ancêtres directs', paternal: 'Côté paternel', maternal: 'Côté maternel' }
/** Seconde sélection, à comparer à celle de l'écran. */
export interface Comparison extends StatisticsFilter {
  isOn: boolean
  scope: Scope
}
const isComparison = (value: unknown): value is Comparison => isFilter(value) && typeof (value as Comparison).isOn === 'boolean' && SCOPES.includes((value as Comparison).scope)
const comparisons = new Map<number, Ref<Comparison>>()
export function comparisonOf(treeId: number) {
  let own = comparisons.get(treeId)
  if (!own) comparisons.set(treeId, (own = stored(`statistiques.comparaison.${treeId}`, { isOn: false, scope: 'same', place: '' }, isComparison)))
  return own
}

/** Tout ce qu'il faut pour calculer une statistique sur une sélection. */
export interface Source {
  tree: LoadedTree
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
  /** Position d'un lieu. undefined tant que les listes de communes ne sont pas lues. */
  placeOf?: PlaceOf | undefined
}

export const includesVague = stored<boolean>('statistiques.dates-imprecises', false, (value) => typeof value === 'boolean')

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
  const statistics = ageStatistics(isSiblings ? siblingSelection(source) : source.selection, measure, includesVague.value)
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
