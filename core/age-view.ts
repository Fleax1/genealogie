import {
  ageStatistics, binAges, BIN_YEARS, summarize, type AgeMeasure, type AgeSample, type Selection, type Sex, type Summary,
} from './statistics.ts'
import { centuryLabel, EXCLUSIONS, GROUPS, groupLabels, type Exclusion } from './stat-source.ts'

/** Contenu d'un cadre « âge » : le même à l'écran et dans le PDF. */
export interface AgeView {
  /** undefined si aucun âge ne se calcule. */
  summary: Summary | undefined
  /** Les ancêtres, leurs frères et sœurs, puis tous ensemble. Vide sans frères et sœurs à comparer. */
  longevity: { label: string; summary: Summary | undefined; part: 'all' | 'siblings' | undefined }[]
  labels: Record<Sex, string>
  /** Groupes présents. */
  groups: Sex[]
  bins: { from: number; to: number; key: string; total: number; counts: Record<Sex, number> }[]
  /** Colonnes du détail par siècle. « » réunit tout le monde. */
  columns: (Sex | '')[]
  centuries: { key: string; label: string; cells: { group: Sex | ''; summary: Summary | undefined }[] }[]
  exclusions: { kind: Exclusion; count: number }[]
}

export function ageView(measure: AgeMeasure, selection: Selection, includesVague: boolean, siblings?: Selection): AgeView {
  const statistics = ageStatistics(selection, measure, includesVague)
  const { samples } = statistics
  const summary = summarize(samples)
  const others = siblings && ageStatistics(siblings, measure, includesVague).samples
  const groups = GROUPS.filter((group) => samples.some((sample) => sample.group === group))
  // Un écart entre conjoints n'a pas de colonne par sexe : elle compterait autre chose.
  const columns: (Sex | '')[] = measure === 'gap' || groups.length < 2 ? [''] : ['', ...groups]
  const centuries = Map.groupBy(samples, ({ century }): string => String(century ?? 'none'))
  const within = (list: readonly AgeSample[], group: Sex | '') => (group ? list.filter((one) => one.group === group) : list)
  return {
    summary, groups, columns, labels: groupLabels(measure),
    longevity: others ? [
      { label: 'Ancêtres directs', summary, part: 'all' }, { label: 'Leurs frères et sœurs', summary: summarize(others), part: 'siblings' },
      { label: 'Tous ensemble', summary: summarize([...samples, ...others]), part: undefined },
    ] : [],
    bins: binAges(samples, BIN_YEARS[measure]).map(({ from, to, samples: list }) => ({
      from, to, key: `${from}-${to}`, total: list.length, counts: Object.fromEntries(GROUPS.map((group) => [group, within(list, group).length])) as Record<Sex, number>,
    })),
    centuries: [...centuries].sort(([a], [b]) => (Number(a) || Infinity) - (Number(b) || Infinity)).map(([key, list]) => ({
      key, label: key === 'none' ? 'Non daté' : centuryLabel(Number(key)), cells: columns.map((group) => ({ group, summary: summarize(within(list, group)) })),
    })),
    exclusions: EXCLUSIONS.map((kind) => ({ kind, count: statistics[kind].length })).filter(({ count }) => count > 0),
  }
}
