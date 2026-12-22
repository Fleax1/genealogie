import type { Ref } from 'vue'
import {
  ageStatistics, AGE_MEASURES, crossJobs, groupJobs, HANDOVERS, jobHandovers, OTHERS, readFacts, UNKNOWN,
  type AgeMeasure, type AgeSample, type AgeStatistics, type Facts, type Handover, type JobAxis, type Selection, type Sex, type StatisticsFilter,
} from '../../core/statistics.ts'
import { isRecord, stored } from './stored.ts'
import type { LoadedTree } from './tree-data.ts'
import { plural } from './trees.ts'

export const THEMES = ['jobs', 'ages'] as const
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
const isSettings = (value: unknown): value is StatisticsSettings =>
  isRecord(value) && THEMES.includes(value.theme as Theme) && typeof value.place === 'string' && [undefined, 'M', 'F', 'U'].includes(value.sex as Sex) &&
  (value.century === undefined || value.century === 'none' || Number.isInteger(value.century))
const settings = new Map<number, Ref<StatisticsSettings>>()
export function settingsOf(treeId: number) {
  let own = settings.get(treeId)
  if (!own) settings.set(treeId, (own = stored(`statistiques.${treeId}`, { theme: 'jobs', place: '' }, isSettings)))
  return own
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
  entries: { ids: readonly number[]; note?: string }[]
}

/** Personnes derrière un nombre. undefined si l'adresse ne désigne rien. */
export function readList(key: string, selection: Selection): PeopleList | undefined {
  const [kind, ...rest] = key.split('|')
  if (kind === 'age') return readAgeList(rest, selection)
  const { facts } = selection
  const groups = groupJobs(selection)
  const labelOf = (job: string) => (job === OTHERS ? 'Autres métiers' : groups.find((group) => group.key === job)?.label)
  /** Le texte du fichier, à côté du nom regroupé. */
  const withTexts = (ids: readonly number[], job?: string) => ids.map((id) => {
    const texts = facts.of.get(id)!.jobs.filter((one) => job === undefined || job === OTHERS || one.key === job).map(({ text }) => text)
    return { ids: [id], note: [...new Set(texts)].join(' · ') }
  })

  if (kind === 'known') return { title: 'Avec un métier connu', entries: withTexts(selection.people.flatMap(({ id, jobs }) => (jobs.length > 0 ? [id] : []))) }
  if (kind === 'jobless') return { title: 'Sans profession, d’après le fichier', entries: selection.people.flatMap(({ id, isJobless }) => (isJobless ? [{ ids: [id] }] : [])) }
  if (kind === 'job') {
    const group = groups.find((one) => one.key === rest[0])
    return group && { title: group.label, entries: withTexts(group.ids, group.key) }
  }
  if (kind === 'grid') {
    const [axis, row = '', column = ''] = rest as [JobAxis, string?, string?]
    if (axis !== 'century' && axis !== 'commune') return undefined
    const ids = crossJobs(selection, groups, axis, GRID_ROWS, GRID_COLUMNS).rows.find((one) => one.key === row)?.cells.get(column)
    const where = axis === 'century' && column !== UNKNOWN ? `${columnLabel(axis, column, facts)} siècle` : ids && columnLabel(axis, column, facts)
    return ids && { title: `${labelOf(row)} · ${where}`, entries: withTexts(ids, row) }
  }
  if (kind === 'handover') {
    const which = rest[0] as Handover | 'any'
    if (which !== 'any' && !HANDOVERS.includes(which)) return undefined
    const { known: all, same } = jobHandovers(selection)[which]
    const title = which === 'any' ? 'Métier d’un parent repris' : `Métier repris, ${HANDOVER_LABELS[which].toLowerCase()}`
    return rest[1] === 'known' ? { title: 'Métier de l’enfant et d’un parent connus', entries: withTexts(all) } : { title, entries: withTexts(same) }
  }
}

function readAgeList([name, kind = '', value = '', group = '']: string[], selection: Selection): PeopleList | undefined {
  const measure = name as AgeMeasure
  if (!AGE_MEASURES.includes(measure)) return undefined
  const statistics = ageStatistics(selection, measure, includesVague.value)
  const { title } = MEASURES[measure]
  if (EXCLUSIONS.includes(kind as Exclusion)) {
    return { title: `${title} : ${EXCLUSION_LABELS[kind as Exclusion]}`, entries: statistics[kind as Exclusion].map((ids) => ({ ids })) }
  }
  const samples = samplesIn(statistics, kind, value, group).toSorted((a, b) => a.years - b.years)
  const range = kind === 'bin' ? value.replace('-', ' à ') + ' ans' : kind === 'century' ? (value === 'none' ? 'non daté' : `${centuryLabel(Number(value))} siècle`) : ''
  const label = group && groupLabels(measure)[group as Sex]?.toLowerCase()
  return { title: [title, range, label].filter(Boolean).join(' · '), entries: samples.map(({ ids, years: age }) => ({ ids, note: measure === 'gap' ? `${years(age)} d’écart` : years(age) })) }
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
