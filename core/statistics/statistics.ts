import { filiationsOf, parentageOf } from '../tree/ancestors.ts'
import { jdnToGregorian } from '../dates/calendars.ts'
import { jobsOf, type CompactEvent, type CompactFamily, type TreeIndex } from '../tree/compact.ts'
import { parseDate } from '../dates/dates.ts'
import { isNoJob, jobsIn, labelOf, type Job } from './jobs.ts'
import { YEAR } from '../research/missing.ts'
import { placeTest } from '../research/missing-list.ts'
import { searchKey } from '../text/text.ts'

/**
 * Statistiques d'un arbre. Chaque nombre vient d'une liste de personnes, que l'écran ouvre au clic.
 * Une personne masquée n'entre dans aucun nombre ni aucune liste.
 */

export type Sex = 'M' | 'F' | 'U'

/** Une date trop vague ne sert à aucun calcul d'âge, même quand on accepte les dates imprécises. */
const MAX_SPAN_YEARS = 12
/** Au-delà, l'une des deux dates est fausse. */
const MAX_AGE = 120
/** Époque d'un métier sans date : la personne à cet âge. */
const WORKING_AGE = 30

/** Une date utilisable. « AFT » et « BEF » n'ont qu'une borne et n'en donnent pas. */
export interface Moment {
  min: number
  max: number
  day: number
  isExact: boolean
}

export interface JobFact extends Job {
  century?: number | undefined
  commune?: string | undefined
}

export interface PersonFacts {
  id: number
  sex: Sex
  /** Siècle de naissance. */
  century?: number | undefined
  jobs: readonly JobFact[]
  /** Le fichier dit « sans profession », et ne donne aucun métier. */
  isJobless: boolean
}

export interface Facts {
  tree: TreeIndex
  /** Dans l'ordre du fichier, sans les personnes masquées. */
  people: readonly PersonFacts[]
  of: ReadonlyMap<number, PersonFacts>
  moment: (event: Pick<CompactEvent, 'date'> | undefined) => Moment | undefined
  /** Écriture affichée de chaque commune, par clé. */
  communes: ReadonlyMap<string, string>
  /** Clé de la commune d'un lieu, d'après son rang. */
  communeAt: (place: number | undefined) => string | undefined
}

export const centuryOf = (day: number) => Math.ceil(jdnToGregorian(Math.floor(day)).year / 100)

/** Commune d'un lieu : sa première partie, sans l'adresse que certains logiciels mettent devant, entre parenthèses. */
export function communeOf(place: string): string {
  const parts = place.replace(/\([^)]*\)/g, ' ').split(',').map((part) => part.replace(/\s+/g, ' ').trim())
  return parts.find((part) => /\p{L}/u.test(part)) ?? ''
}

/** Ce que les calculs demandent souvent, lu une fois par import. */
export function readFacts(tree: TreeIndex): Facts {
  const moments = new Map<string, Moment | undefined>()
  const moment: Facts['moment'] = (event) => {
    const date = event?.date
    if (!date) return undefined
    if (!moments.has(date)) {
      const parsed = parseDate(date)
      const { min, max } = parsed ?? { min: null, max: null }
      moments.set(date, min === null || max === null ? undefined : { min, max, day: (min + max) / 2, isExact: parsed!.kind === 'exact' && min === max })
    }
    return moments.get(date)
  }
  /** « Depuis 1820 » : le métier est bien exercé en 1820. */
  const jobDay = (date: string | undefined): number | undefined => {
    const parsed = date ? parseDate(date) : null
    if (parsed?.kind === 'from') return parsed.min!
    if (parsed?.kind === 'to') return parsed.max!
    return moment({ ...(date && { date }) })?.day
  }

  const communes = new Map<string, string>()
  const communeKeys = tree.places.map((place) => {
    const label = communeOf(place)
    const key = searchKey(label)
    if (key && !communes.has(key)) communes.set(key, label)
    return key || undefined
  })
  const communeAt = (place: number | undefined) => (place === undefined ? undefined : communeKeys[place])
  const readings = new Map<string, readonly Job[]>()
  const read = (text: string) => {
    let jobs = readings.get(text)
    if (!jobs) readings.set(text, (jobs = jobsIn(text)))
    return jobs
  }

  const people = tree.people.filter(({ isHidden }) => !isHidden).map((person): PersonFacts => {
    const { id, sex, birth, death } = person
    const born = moment(birth)?.day
    const texts = jobsOf(person)
    const jobs = texts.flatMap(({ text, date, place }): JobFact[] => {
      const found = read(text)
      if (found.length === 0) return []
      const died = moment(death)?.day
      const wed = (tree.unions.get(id) ?? []).map(({ marriage }) => moment(marriage)?.day).find((day) => day !== undefined)
      const usual = born === undefined ? undefined : Math.min(born + WORKING_AGE * YEAR, died ?? Infinity)
      const day = jobDay(date) ?? usual ?? wed ?? died
      const commune = communeAt(place) ?? communeAt(death?.place) ?? communeAt(birth?.place)
      return found.map((job) => ({ ...job, century: day === undefined ? undefined : centuryOf(day), commune }))
    })
    return {
      id, sex: sex === 'M' || sex === 'F' ? sex : 'U', century: born === undefined ? undefined : centuryOf(born), jobs,
      isJobless: jobs.length === 0 && texts.some(({ text }) => isNoJob(text)),
    }
  })
  return { tree, people, of: new Map(people.map((person) => [person.id, person])), moment, communes, communeAt }
}

/** Réglages de l'écran. Tout s'ajoute au filtre « Ancêtres directs ». */
export interface StatisticsFilter {
  sex?: Sex | undefined
  /** Siècle de naissance. « none » : naissance non datée. */
  century?: number | 'none' | undefined
  place: string
}

export interface Selection {
  facts: Facts
  people: readonly PersonFacts[]
  /** Filtre « Ancêtres directs » seul. Un proche qu'il écarte n'est jamais montré. */
  isKept: (id: number) => boolean
}

export function selectPeople(facts: Facts, { sex, century, place }: StatisticsFilter, isKept: (id: number) => boolean = () => true): Selection {
  const isThere = placeTest(facts.tree, place, 'any')
  const people = facts.people.filter((person) =>
    isKept(person.id) && (!sex || person.sex === sex) && (century === undefined || (person.century ?? 'none') === century) && (!isThere || isThere(person.id)))
  return { facts, people, isKept: (id) => facts.of.has(id) && isKept(id) }
}

// Métiers

export interface JobGroup {
  key: string
  label: string
  /** Chaque personne une fois, même si le métier est cité plusieurs fois. */
  ids: number[]
  /** Écritures du fichier, de la plus fréquente à la plus rare. */
  texts: { text: string; count: number }[]
}

/** Métiers de la sélection, du plus au moins exercé. */
export function groupJobs({ people }: Pick<Selection, 'people'>): JobGroup[] {
  const groups = new Map<string, { ids: Set<number>; jobs: Job[] }>()
  for (const { id, jobs } of people) {
    for (const job of jobs) {
      let group = groups.get(job.key)
      if (!group) groups.set(job.key, (group = { ids: new Set(), jobs: [] }))
      group.ids.add(id)
      group.jobs.push(job)
    }
  }
  return [...groups]
    .map(([key, { ids, jobs }]) => {
      const counts = new Map<string, number>()
      for (const { text } of jobs) counts.set(text, (counts.get(text) ?? 0) + 1)
      const texts = [...counts].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count)
      return { key, label: labelOf(jobs), ids: [...ids], texts }
    })
    .sort((a, b) => b.ids.length - a.ids.length || a.label.localeCompare(b.label, 'fr'))
}

export type JobAxis = 'century' | 'commune'
/** Ligne ou colonne qui réunit celles qui n'ont pas la place d'être montrées. */
export const OTHERS = '*'
/** Colonne des métiers sans époque ou sans lieu connu. */
export const UNKNOWN = '?'

export interface JobGrid {
  columns: { key: string; ids: number[] }[]
  rows: { key: string; cells: Map<string, number[]> }[]
}

/** Une personne dans une case. */
export interface CrossItem {
  id: number
  row: string
  column: string
}

/** Tableau croisé. Une case compte des personnes, chacune une fois. Les lignes et colonnes en trop sont réunies dans « Autres ». */
export function crossTable(items: readonly CrossItem[], shownRows: readonly string[], axis: JobAxis, maxColumns: number): JobGrid {
  const totals = new Map<string, Set<number>>()
  for (const { id, column } of items) totals.set(column, (totals.get(column) ?? new Set()).add(id))
  const known = [...totals.keys()].filter((key) => key !== UNKNOWN)
  known.sort(axis === 'century' ? (a, b) => Number(a) - Number(b) : (a, b) => totals.get(b)!.size - totals.get(a)!.size || a.localeCompare(b, 'fr'))
  // Les siècles gardent tous leur colonne.
  const shown = axis === 'century' || known.length <= maxColumns ? known : known.slice(0, maxColumns)
  const [keptRows, keptColumns] = [new Set(shownRows), new Set([...shown, UNKNOWN])]

  const rows = new Map<string, Map<string, Set<number>>>()
  const columns = new Map<string, Set<number>>()
  for (const item of items) {
    const column = keptColumns.has(item.column) ? item.column : OTHERS
    const row = keptRows.has(item.row) ? item.row : OTHERS
    const cells = rows.get(row) ?? new Map<string, Set<number>>()
    rows.set(row, cells.set(column, (cells.get(column) ?? new Set()).add(item.id)))
    columns.set(column, (columns.get(column) ?? new Set()).add(item.id))
  }
  return {
    columns: [...shown, OTHERS, UNKNOWN].flatMap((key) => (columns.has(key) ? [{ key, ids: [...columns.get(key)!] }] : [])),
    rows: [...shownRows, OTHERS].flatMap((key) =>
      rows.has(key) ? [{ key, cells: new Map([...rows.get(key)!].map(([column, ids]) => [column, [...ids]])) }] : []),
  }
}

/** Métiers croisés avec les siècles ou les communes. */
export const crossJobs = ({ people }: Pick<Selection, 'people'>, groups: readonly JobGroup[], axis: JobAxis, maxRows: number, maxColumns: number): JobGrid =>
  crossTable(people.flatMap(({ id, jobs }) => jobs.map((job) => ({ id, row: job.key, column: String(job[axis] ?? UNKNOWN) }))), groups.slice(0, maxRows).map(({ key }) => key), axis, maxColumns)

export const HANDOVERS = ['father-son', 'father-daughter', 'mother-son', 'mother-daughter'] as const
export type Handover = (typeof HANDOVERS)[number]
export interface HandoverCount {
  /** Enfants dont le métier et celui de ce parent sont connus. */
  known: number[]
  /** Parmi eux, ceux qui ont exercé un métier de ce parent. */
  same: number[]
}

/** Métiers transmis de parent à enfant, par le sang. Un enfant compte une fois dans `any`, même si ses deux parents ont le même métier. */
export function jobHandovers({ facts, people, isKept }: Selection): Record<Handover | 'any', HandoverCount> {
  const counts = Object.fromEntries(['any', ...HANDOVERS].map((key) => [key, { known: [], same: [] }])) as unknown as Record<Handover | 'any', HandoverCount>
  const add = (key: Handover | 'any', id: number, isSame: boolean) => {
    counts[key].known.push(id)
    if (isSame) counts[key].same.push(id)
  }
  for (const { id, sex, jobs } of people) {
    if (jobs.length === 0) continue
    const parentage = parentageOf(facts.tree, id)
    if (!parentage || parentage.isAdoptive) continue
    const own = new Set(jobs.map(({ key }) => key))
    const results = (['father', 'mother'] as const).flatMap((role) => {
      const parent = parentage[role]
      const theirs = parent !== undefined && parent !== id && isKept(parent) ? facts.of.get(parent)!.jobs : []
      return theirs.length > 0 ? [{ role, isSame: theirs.some(({ key }) => own.has(key)) }] : []
    })
    if (results.length > 0) add('any', id, results.some(({ isSame }) => isSame))
    if (sex !== 'U') for (const { role, isSame } of results) add(`${role}-${sex === 'M' ? 'son' : 'daughter'}`, id, isSame)
  }
  return counts
}

/** De la racine vers ses ancêtres, de père en père ou de mère en mère. S'arrête à une adoption ou à une boucle. */
export function lineage(tree: TreeIndex, rootId: number, line: 'father' | 'mother'): number[] {
  const ids: number[] = []
  const seen = new Set<number>()
  for (let id: number | undefined = rootId; id !== undefined && tree.personOf.has(id) && !seen.has(id);) {
    seen.add(id)
    ids.push(id)
    const parentage = parentageOf(tree, id)
    id = parentage?.isAdoptive ? undefined : parentage?.[line]
  }
  return ids
}

/** Métiers le long d'une lignée, tels qu'écrits dans le fichier. `isInherited` : un métier du parent qui suit. */
export function jobLineage(tree: TreeIndex, rootId: number, line: 'father' | 'mother'): { id: number; texts: string[]; hasJob: boolean; isInherited: boolean }[] {
  const steps = lineage(tree, rootId, line).map((id) => {
    const texts = [...new Set(jobsOf(tree.personOf.get(id)!).map(({ text }) => text.trim()))]
    return { id, texts, keys: new Set(texts.flatMap((text) => jobsIn(text).map(({ key }) => key))) }
  })
  return steps.map(({ id, texts, keys }, rank) => ({ id, texts, hasJob: keys.size > 0, isInherited: [...keys].some((key) => steps[rank + 1]?.keys.has(key)) }))
}

// Âges

export const AGE_MEASURES = ['death', 'marriage', 'first-birth', 'gap'] as const
export type AgeMeasure = (typeof AGE_MEASURES)[number]

export interface AgeSample {
  /** La personne, ou les deux conjoints pour un écart d'âge. */
  ids: readonly number[]
  /** Années révolues. */
  years: number
  /** Sexe de la personne ou, pour un écart, du conjoint le plus âgé. */
  group: Sex
  /** Siècle de naissance ou, pour un écart, de mariage. */
  century?: number | undefined
}

export interface AgeStatistics {
  samples: AgeSample[]
  /** Une date est imprécise. */
  vague: (readonly number[])[]
  /** Une date manque. */
  undated: (readonly number[])[]
  /** Les deux dates se contredisent. */
  odd: (readonly number[])[]
}

type Age = number | 'vague' | 'undated' | 'odd'

/** Années révolues entre deux jours. */
export function completedYears(from: number, to: number): number {
  const [start, end] = [jdnToGregorian(from), jdnToGregorian(to)]
  return end.year - start.year - (end.month < start.month || (end.month === start.month && end.day < start.day) ? 1 : 0)
}

/** Enfants d'un couple sans ceux qu'il a seulement adoptés, chacun une fois. */
export const childrenByBlood = (tree: TreeIndex, family: CompactFamily): number[] =>
  [...new Set(family.children)].filter((child) => filiationsOf(tree, child).some((filiation) => filiation.family === family && filiation.kind !== 'adoptive'))

/** Frères et sœurs, demi-frères et demi-sœurs par le sang de ces personnes, sans elles. */
export function siblingsOf(tree: TreeIndex, ids: Iterable<number>): Set<number> {
  const own = new Set(ids)
  const siblings = new Set<number>()
  for (const id of own) {
    const parentage = parentageOf(tree, id)
    if (!parentage || parentage.isAdoptive) continue
    const families = new Set([parentage.family, ...parentage.family.partners.flatMap((parent) => tree.unions.get(parent) ?? [])])
    for (const family of families) for (const child of childrenByBlood(tree, family)) if (!own.has(child)) siblings.add(child)
  }
  return siblings
}

export function ageStatistics({ facts, people, isKept }: Selection, measure: AgeMeasure, includesVague = false): AgeStatistics {
  const { tree, moment } = facts
  const result: AgeStatistics = { samples: [], vague: [], undated: [], odd: [] }

  /** `isSure` est faux si un événement plus ancien a pu avoir lieu. */
  function between(from: CompactEvent | undefined, to: CompactEvent | undefined, isSure = true): Age {
    if (!from?.date || !to?.date) return from?.phrase || to?.phrase ? 'vague' : 'undated'
    const [start, end] = [moment(from), moment(to)]
    if (!start || !end) return 'vague'
    if (end.max < start.min || end.min - start.max > (MAX_AGE + 1) * YEAR) return 'odd'
    const isExact = start.isExact && end.isExact
    if (!includesVague && !(isExact && isSure)) return 'vague'
    if (isExact) return completedYears(start.min, end.min)
    const isClose = [start, end].every(({ min, max }) => max - min <= MAX_SPAN_YEARS * YEAR)
    return isClose ? Math.max(0, Math.floor((end.day - start.day) / YEAR)) : 'vague'
  }
  const add = (ids: readonly number[], age: Age, group: Sex, century: number | undefined) => {
    if (typeof age === 'number') result.samples.push({ ids, years: age, group, century })
    else result[age].push(ids)
  }
  /** Le premier de ces événements, et s'il est sûr que c'en est le premier. */
  function first(events: readonly (CompactEvent | undefined)[]): { event: CompactEvent | undefined; isSure: boolean } {
    const dated = events.flatMap((event) => {
      const at = moment(event)
      return at ? [{ event, at }] : []
    })
    if (dated.length === 0) return { event: events.find((event) => event?.date) ?? events.find((event) => event?.phrase), isSure: false }
    const earliest = dated.reduce((best, one) => (one.at.day < best.at.day ? one : best))
    return { event: earliest.event, isSure: dated.length === events.length && dated.every((one) => one === earliest || one.at.min >= earliest.at.max) }
  }

  if (measure === 'gap') {
    const seen = new Set<CompactFamily>()
    for (const { id } of people) {
      for (const family of tree.unions.get(id) ?? []) {
        const [one, other] = family.partners
        if (seen.has(family) || one === undefined || other === undefined || one === other || !isKept(one) || !isKept(other)) continue
        seen.add(family)
        const births = [tree.personOf.get(one)?.birth, tree.personOf.get(other)?.birth] as const
        const [a, b] = [moment(births[0])?.day, moment(births[1])?.day]
        const isReversed = a !== undefined && b !== undefined && b < a
        const elder = isReversed ? other : one
        const wed = moment(family.marriage)?.day
        const age = isReversed ? between(births[1], births[0]) : between(births[0], births[1])
        add([one, other], age, a === b ? 'U' : facts.of.get(elder)!.sex, wed === undefined ? undefined : centuryOf(wed))
      }
    }
    return result
  }

  for (const { id, sex, century } of people) {
    const { birth, death } = tree.personOf.get(id)!
    const unions = tree.unions.get(id) ?? []
    if (measure === 'death') {
      if (death) add([id], between(birth, death), sex, century)
    } else if (measure === 'marriage') {
      // Une union dont le mariage n'est pas connu n'en est pas forcément un.
      const { event, isSure } = first(unions.flatMap(({ marriage }) => marriage ?? []))
      if (unions.some(({ marriage }) => marriage)) add([id], between(birth, event, isSure), sex, century)
    } else {
      const children = [...new Set(unions.flatMap((family) => childrenByBlood(tree, family).filter((child) => child !== id)))]
      if (children.length === 0) continue
      const { event, isSure } = first(children.map((child) => tree.personOf.get(child)?.birth))
      add([id], between(birth, event, isSure), sex, century)
    }
  }
  return result
}

export interface Summary {
  count: number
  mean: number
  median: number
}

export const summarize = (samples: readonly Pick<AgeSample, 'years'>[]): Summary | undefined => summarizeValues(samples.map(({ years }) => years))

export function summarizeValues(list: readonly number[]): Summary | undefined {
  if (list.length === 0) return undefined
  const values = list.toSorted((a, b) => a - b)
  const middle = values.length / 2
  return {
    count: values.length,
    mean: values.reduce((sum, one) => sum + one, 0) / values.length,
    median: (values[Math.ceil(middle) - 1]! + values[Math.floor(middle)]!) / 2,
  }
}

/** Largeur des tranches, en années. */
export const BIN_YEARS: Record<AgeMeasure, number> = { death: 10, marriage: 5, 'first-birth': 5, gap: 5 }

export interface AgeBin {
  from: number
  to: number
  samples: AgeSample[]
}

/** Tranches d'âge, de la première à la dernière utile, les vides comprises. */
export function binAges(samples: readonly AgeSample[], size: number): AgeBin[] {
  if (samples.length === 0) return []
  const ranks = samples.map(({ years }) => Math.floor(years / size))
  const [first, last] = [ranks.reduce((a, b) => Math.min(a, b)), ranks.reduce((a, b) => Math.max(a, b))]
  const bins = Array.from({ length: last - first + 1 }, (_, rank): AgeBin => ({ from: (first + rank) * size, to: (first + rank + 1) * size - 1, samples: [] }))
  samples.forEach((sample, position) => bins[ranks[position]! - first]!.samples.push(sample))
  return bins
}
