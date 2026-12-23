import { computed } from 'vue'
import { MISSING_FIELDS } from '../../../core/research/missing.ts'
import { describeAncestors, describeMissing, describeScope, describeStatistics } from '../../../core/print/print-selection.ts'
import type { MissingSubject, StatisticsSubject } from '../../../core/print/print.ts'
import type { Theme } from '../../../core/statistics/stat-source.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { filterOf, missingSort, shownFields } from '../data/missing.ts'
import { comparisonOf, includesVague, jobAxis, settingsOf } from '../data/statistics.ts'

const inWords = (parts: readonly string[]) => parts.join(', ') || 'tout l’arbre'

/** Documents sur l'arbre entier : ils reprennent les réglages des écrans Statistiques et Lacunes. */
export function usePrintedWhole(treeId: number) {
  const { settings: ancestors, isOn } = useAncestorFilter(() => treeId)
  const settings = settingsOf(treeId)
  const comparison = comparisonOf(treeId)
  const filter = filterOf(treeId)
  const kept = computed(() => {
    if (!isOn.value) return undefined
    const { side, from, to } = ancestors.value
    return { side, from, to }
  })
  const own = computed(() => kept.value && { kept: kept.value })
  return {
    /** Personnes comptées, en mots. */
    statisticsPeople: computed(() => {
      const first = inWords([...describeAncestors(kept.value), ...describeStatistics(settings.value)])
      if (!comparison.value.isOn) return first
      const { scope } = comparison.value
      return `${first}, comparé à ${inWords([...(scope === 'same' ? ['mêmes personnes'] : describeScope(scope)), ...describeStatistics(comparison.value)])}`
    }),
    missingPeople: computed(() => inWords([...describeAncestors(kept.value), ...describeMissing(filter.value)])),
    statistics(themes: readonly Theme[]): StatisticsSubject {
      const { sex, century, place } = settings.value
      const { isOn: isCompared, ...other } = comparison.value
      return { kind: 'statistics', themes, filter: { sex, century, place }, axis: jobAxis.value, ...(includesVague.value && { isVague: true }), ...(isCompared && { comparison: other }), ...own.value }
    },
    missing: (isSought: boolean): MissingSubject => ({
      kind: 'missing', filter: filter.value, sort: missingSort.value, fields: MISSING_FIELDS.filter((field) => shownFields.value.includes(field)), ...(isSought && { isSought }), ...own.value,
    }),
  }
}
