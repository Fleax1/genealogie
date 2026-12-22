<script setup lang="ts">
import { computed, ref } from 'vue'
import type { JobGroup } from '../../../core/statistics.ts'
import { tooltipBox, type ChartColors } from '../chart.ts'
import { formatNumber, plural } from '../trees.ts'
import ChartBox from './ChartBox.vue'
import StatCard from './StatCard.vue'

/** Métiers les plus fréquents. Le tableau les donne tous, avec les textes du fichier. */
const props = defineProps<{ groups: readonly JobGroup[] }>()
const emit = defineEmits<{ open: [job: string] }>()
const BARS = 12
const ROW = 30
const PAGE = 100

const isTable = ref(false)
const shown = ref(PAGE)
const bars = computed(() => props.groups.slice(0, BARS))
const texts = ({ texts: list }: JobGroup) => list.map(({ text, count }) => (list.length > 1 ? `${text} (${formatNumber(count)})` : text)).join(', ')

const option = computed(() => {
  const list = bars.value
  return (colors: ChartColors, width: number) => ({
    grid: { left: 0, right: 40, top: 0, bottom: 0, containLabel: false, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    xAxis: { type: 'value', show: false, max: 'dataMax' },
    yAxis: {
      type: 'category', inverse: true, data: list.map(({ label }) => label), axisTick: { show: false }, axisLine: { show: false },
      axisLabel: { color: colors.text, fontSize: 13, width: Math.min(220, width * 0.42), overflow: 'truncate' },
    },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'none' }, confine: true, backgroundColor: colors.surface, borderColor: colors.line, padding: 10,
      formatter: (points: { dataIndex: number }[]) => {
        const group = list[points[0]!.dataIndex]!
        return tooltipBox(group.label, [{ value: plural(group.ids.length, 'personne'), label: '' }, ...(group.texts.length > 1 ? [{ value: '', label: texts(group) }] : [])])
      },
    },
    series: [{
      id: 'jobs', type: 'bar', data: list.map(({ ids }) => ids.length), barMaxWidth: 18, barMinHeight: 3,
      itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', color: colors.text, fontWeight: 600, formatter: ({ value }: { value: number }) => formatNumber(value) },
    }],
  })
})
</script>

<template>
  <StatCard v-model:is-table="isTable" title="Métiers les plus fréquents" help="« Journalier » et « journalière » comptent ensemble. Une personne qui a eu deux métiers compte dans chacun." has-table>
    <table v-if="isTable" class="w-full text-sm">
      <thead class="text-left text-muted">
        <tr class="border-b border-default"><th class="py-2 pr-3 font-medium">Métier</th><th class="py-2 pr-3 font-medium max-sm:hidden">Écrit dans le fichier</th><th class="py-2 text-right font-medium">Personnes</th></tr>
      </thead>
      <tbody>
        <tr v-for="group in groups.slice(0, shown)" :key="group.key" class="border-b border-default last:border-0">
          <th scope="row" class="py-1.5 pr-3 text-left font-medium">
            <button type="button" class="cursor-pointer rounded-sm py-1 text-left text-highlighted underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary" @click="emit('open', group.key)">{{ group.label }}</button>
            <span class="block font-normal text-muted sm:hidden">{{ texts(group) }}</span>
          </th>
          <td class="py-1.5 pr-3 text-muted max-sm:hidden">{{ texts(group) }}</td>
          <td class="py-1.5 text-right text-highlighted tabular-nums">{{ formatNumber(group.ids.length) }}</td>
        </tr>
      </tbody>
    </table>
    <template v-else>
      <ChartBox :label="`Métiers les plus fréquents : ${bars.map(({ label, ids }) => `${label} ${ids.length}`).join(', ')}`" :height="bars.length * ROW" is-horizontal :option="option" @choose="emit('open', bars[$event]!.key)" />
      <UButton v-if="groups.length > BARS" class="mt-3" color="neutral" variant="subtle" @click="isTable = true">Voir les {{ formatNumber(groups.length) }} métiers</UButton>
    </template>
    <UButton v-if="isTable && groups.length > shown" class="mt-3" color="neutral" variant="subtle" @click="shown += PAGE">Afficher la suite ({{ formatNumber(shown) }} sur {{ formatNumber(groups.length) }})</UButton>
  </StatCard>
</template>
