import { ref, type Ref } from 'vue'
import { SCOPES, THEMES, type Scope, type Theme } from '../../../core/statistics/stat-source.ts'
import { readFacts, type Facts, type JobAxis, type Sex, type StatisticsFilter } from '../../../core/statistics/statistics.ts'
import { isRecord, stored } from './stored.ts'
import type { LoadedTree } from './tree-data.ts'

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

/** Répartition des métiers, par siècle ou par commune. */
export const jobAxis = ref<JobAxis>('century')
export const includesVague = stored<boolean>('statistiques.dates-imprecises', false, (value) => typeof value === 'boolean')
