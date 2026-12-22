<script setup lang="ts">
import { computed, ref } from 'vue'
import { ageStatistics, binAges, BIN_YEARS, summarize, type AgeMeasure, type AgeSample, type Selection, type Sex } from '../../../core/statistics.ts'
import { tooltipBox, type ChartColors } from '../chart.ts'
import { centuryLabel, EXCLUSION_LABELS, EXCLUSIONS, GROUPS, groupLabels, MEASURES, peopleOrCouples, SMALL_COUNT, years, type ListKey } from '../statistics.ts'
import { formatNumber } from '../trees.ts'
import ChartBox from './ChartBox.vue'
import StatCard from './StatCard.vue'

/** Un âge : médiane, effectif, répartition et détail par siècle. Chaque nombre ouvre sa liste. */
const props = defineProps<{ measure: AgeMeasure; selection: Selection; includesVague: boolean; note?: string | undefined; siblings?: Selection | undefined }>()
const emit = defineEmits<{ open: [key: ListKey] }>()

const isTable = ref(false)
const statistics = computed(() => ageStatistics(props.selection, props.measure, props.includesVague))
const summary = computed(() => summarize(statistics.value.samples))
/** Les ancêtres, leurs frères et sœurs, puis tous ensemble. */
const longevity = computed(() => {
  if (!props.siblings) return []
  const others = ageStatistics(props.siblings, props.measure, props.includesVague).samples
  return [
    { label: 'Ancêtres directs', summary: summary.value, part: 'all' }, { label: 'Leurs frères et sœurs', summary: summarize(others), part: 'siblings' },
    { label: 'Tous ensemble', summary: summarize([...statistics.value.samples, ...others]), part: undefined },
  ]
})
const labels = computed(() => groupLabels(props.measure))
const groups = computed(() => GROUPS.filter((group) => statistics.value.samples.some((sample) => sample.group === group)))
const bins = computed(() =>
  binAges(statistics.value.samples, BIN_YEARS[props.measure]).map(({ from, to, samples }) => ({
    from, to, key: `${from}-${to}`, total: samples.length, counts: Object.fromEntries(GROUPS.map((group) => [group, samples.filter((one) => one.group === group).length])) as Record<Sex, number>,
  })))
const exclusions = computed(() => EXCLUSIONS.map((kind) => ({ kind, count: statistics.value[kind].length })).filter(({ count }) => count > 0))

/** Un écart entre conjoints n'a pas de colonne par sexe : elle compterait autre chose. */
const columns = computed((): (Sex | '')[] => (props.measure === 'gap' || groups.value.length < 2 ? [''] : ['', ...groups.value]))
const centuries = computed(() => {
  const all = new Map<string, AgeSample[]>()
  for (const sample of statistics.value.samples) {
    const key = String(sample.century ?? 'none')
    const list = all.get(key)
    if (list) list.push(sample)
    else all.set(key, [sample])
  }
  return [...all].sort(([a], [b]) => (Number(a) || Infinity) - (Number(b) || Infinity)).map(([key, samples]) => ({
    key, label: key === 'none' ? 'Non daté' : centuryLabel(Number(key)),
    cells: columns.value.map((group) => ({ group, summary: summarize(group ? samples.filter((one) => one.group === group) : samples) })),
  }))
})

const option = computed(() => {
  const [list, shown, names] = [bins.value, groups.value, labels.value]
  return (colors: ChartColors) => ({
    grid: { left: 0, right: 8, top: 22, bottom: 0, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    xAxis: {
      type: 'category', data: list.map(({ from, to }) => `${from}–${to}`), axisTick: { show: false }, axisLine: { lineStyle: { color: colors.line } },
      axisLabel: { color: colors.muted, fontSize: 11, hideOverlap: true },
    },
    yAxis: { type: 'value', minInterval: 1, splitNumber: 4, axisLabel: { color: colors.muted, fontSize: 11 }, splitLine: { lineStyle: { color: colors.line } } },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { opacity: 0.4 } }, confine: true, backgroundColor: colors.surface, borderColor: colors.line, padding: 10,
      formatter: (points: { dataIndex: number }[]) => {
        const { from, to, counts } = list[points[0]!.dataIndex]!
        return tooltipBox(`${from} à ${to} ans`, shown.map((group) => ({ color: colors[group], value: formatNumber(counts[group]), label: names[group].toLowerCase() })))
      },
    },
    series: [
      ...shown.map((group) => ({
        id: group, name: names[group], type: 'bar', stack: 'all', barMaxWidth: 24, barCategoryGap: '20%',
        // Le bout arrondi va à la partie du haut.
        data: list.map(({ counts }) => ({ value: counts[group], itemStyle: { borderRadius: shown.findLast((one) => counts[one] > 0) === group ? [4, 4, 0, 0] : 0 } })),
        itemStyle: { color: colors[group], borderColor: colors.surface, borderWidth: 1 },
      })),
      // Effectif total, posé en haut de chaque barre.
      {
        id: 'total', type: 'bar', stack: 'all', silent: true, data: list.map(() => 0),
        label: { show: true, position: 'top', color: colors.text, fontWeight: 600, fontSize: 11, formatter: ({ dataIndex }: { dataIndex: number }) => (list[dataIndex]!.total ? formatNumber(list[dataIndex]!.total) : '') },
      },
    ],
  })
})
const choose = (rank: number, group = '') => {
  const bin = bins.value[rank]
  if (bin && (group ? bin.counts[group as Sex] : bin.total)) emit('open', ['age', props.measure, 'bin', bin.key, group])
}
const LINK = 'cursor-pointer rounded-sm underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary'
</script>

<template>
  <StatCard v-model:is-table="isTable" :title="MEASURES[measure].title" :help="MEASURES[measure].help" :has-table="summary !== undefined">
    <template v-if="summary">
      <div class="flex flex-wrap items-end gap-x-6 gap-y-2">
        <p><span class="block text-sm text-muted">Médiane</span><span class="text-3xl font-semibold tracking-tight text-highlighted">{{ years(summary.median) }}</span></p>
        <p><span class="block text-sm text-muted">Moyenne</span><span class="text-lg font-semibold text-highlighted">{{ years(summary.mean, 1) }}</span></p>
        <p>
          <span class="block text-sm text-muted">Effectif</span>
          <button type="button" class="text-lg font-semibold text-highlighted" :class="LINK" @click="emit('open', ['age', measure, 'all'])">{{ peopleOrCouples(measure, summary.count) }}</button>
        </p>
        <UBadge v-if="summary.count < SMALL_COUNT" class="mb-1" color="warning" variant="subtle" icon="i-lucide-triangle-alert">Petit effectif</UBadge>
      </div>
      <UAlert v-if="note" class="mt-3" color="warning" variant="subtle" icon="i-lucide-info" :description="note" />
      <table v-if="longevity.length > 0" class="mt-3 w-full text-sm tabular-nums" aria-label="Longévité comparée">
        <tbody>
          <tr v-for="row in longevity" :key="row.label" class="border-b border-default last:border-0">
            <th scope="row" class="py-1.5 text-left font-normal text-default">{{ row.label }}</th>
            <td class="py-1.5 text-right">
              <component :is="row.part ? 'button' : 'span'" v-if="row.summary" :type="row.part ? 'button' : undefined" :class="row.part && 'cursor-pointer rounded-sm hover:text-primary'" @click="row.part && emit('open', ['age', measure, row.part])">
                <span class="font-semibold text-highlighted">{{ years(row.summary.median) }}</span> <span :class="row.summary.count < SMALL_COUNT ? 'text-warning' : 'text-muted'">({{ formatNumber(row.summary.count) }})</span>
              </component>
              <span v-else class="text-dimmed">aucun âge connu</span>
            </td>
          </tr>
        </tbody>
      </table>

      <ul v-if="groups.length > 1 && !isTable" class="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-toned" aria-label="Légende">
        <li v-for="group in groups" :key="group" class="flex items-center gap-1.5"><span class="size-2.5 rounded-[3px]" :style="{ background: `var(--chart-${{ M: 'male', F: 'female', U: 'other' }[group]})` }" /> {{ labels[group] }}</li>
      </ul>
      <table v-if="isTable" class="mt-4 w-full text-sm tabular-nums">
        <thead class="text-muted"><tr class="border-b border-default"><th class="py-2 text-left font-medium">Années</th><th v-for="group in groups" :key="group" class="py-2 text-right font-medium">{{ labels[group] }}</th></tr></thead>
        <tbody>
          <tr v-for="(bin, rank) in bins" :key="bin.key" class="border-b border-default last:border-0">
            <th scope="row" class="py-1.5 text-left font-normal text-default">{{ bin.from }} à {{ bin.to }} ans</th>
            <td v-for="group in groups" :key="group" class="py-1.5 text-right">
              <button v-if="bin.counts[group]" type="button" class="min-w-8 py-1 text-right text-highlighted" :class="LINK" @click="choose(rank, group)">{{ formatNumber(bin.counts[group]) }}</button>
              <span v-else class="text-dimmed">0</span>
            </td>
          </tr>
        </tbody>
      </table>
      <ChartBox v-else class="mt-2" :label="`${MEASURES[measure].title}, par tranche : ${bins.map(({ from, to, total }) => `${from} à ${to} ans ${total}`).join(', ')}`" :height="210" :option="option" @choose="choose" />

      <h3 class="mt-5 text-sm font-medium text-highlighted">Médiane par siècle {{ measure === 'gap' ? 'de mariage' : 'de naissance' }}</h3>
      <div class="overflow-x-auto">
        <table class="mt-1 w-full text-sm tabular-nums">
          <thead class="text-muted">
            <tr class="border-b border-default"><th class="py-1.5 text-left font-medium">Siècle</th><th v-for="group in columns" :key="group" class="py-1.5 pl-2 text-right font-medium">{{ group ? labels[group] : 'Ensemble' }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="century in centuries" :key="century.key" class="border-b border-default last:border-0">
              <th scope="row" class="py-1 text-left font-normal text-default">{{ century.label }}</th>
              <td v-for="cell in century.cells" :key="cell.group" class="py-1 pl-2 text-right">
                <button v-if="cell.summary" type="button" class="cursor-pointer rounded-sm py-1 hover:text-primary" :aria-label="`${century.label}, ${cell.group ? labels[cell.group] : 'ensemble'} : ${years(cell.summary.median)}, ${peopleOrCouples(measure, cell.summary.count)}`" @click="emit('open', ['age', measure, 'century', century.key, cell.group])">
                  <span class="text-highlighted">{{ years(cell.summary.median) }}</span> <span class="text-muted">({{ formatNumber(cell.summary.count) }})</span>
                </button>
                <span v-else class="text-dimmed">–</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <p v-else class="text-sm text-muted">Aucun âge à calculer avec ces réglages.</p>

    <p v-if="exclusions.length > 0" class="mt-4 text-sm text-muted">
      Non comptés :
      <template v-for="({ kind, count }, rank) in exclusions" :key="kind">
        <template v-if="rank > 0">, </template><button type="button" :class="LINK" @click="emit('open', ['age', measure, kind])">{{ formatNumber(count) }} pour {{ EXCLUSION_LABELS[kind] }}</button>
      </template>.
    </p>
  </StatCard>
</template>
