<script setup lang="ts">
import { computed, ref } from 'vue'
import { tooltipBox, type ChartColors } from '../../ui/chart.ts'
import type { Body, Cell } from '../../../../core/statistics/stat-views.ts'
import { formatNumber, plural } from '../../data/trees.ts'
import ChartBox from './ChartBox.vue'

/** Classement. Le tableau donne toutes les lignes, avec les textes du fichier. */
const props = defineProps<{ title: string; body: Extract<Body, { kind: 'rank' }> }>()
const isTable = defineModel<boolean>('isTable', { required: true })
const emit = defineEmits<{ open: [cell: Cell] }>()
const BARS = 12
const ROW = 30
const PAGE = 100

const shown = ref(PAGE)
const bars = computed(() => props.body.rows.slice(0, BARS))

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
      extraCssText: 'max-width: 20rem; white-space: normal',
      formatter: (points: { dataIndex: number }[]) => {
        const { label, texts, cell } = list[points[0]!.dataIndex]!
        return tooltipBox(label, [{ value: plural(cell.count, 'personne'), label: '' }, ...(texts === label ? [] : [{ value: '', label: texts }])])
      },
    },
    series: [{
      id: 'rows', type: 'bar', data: list.map(({ cell }) => cell.count), barMaxWidth: 18, barMinHeight: 3,
      itemStyle: { color: colors.primary, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', color: colors.text, fontWeight: 600, formatter: ({ value }: { value: number }) => formatNumber(value) },
    }],
  })
})
</script>

<template>
  <table v-if="isTable" class="w-full text-sm">
    <thead class="text-left text-muted">
      <tr class="border-b border-default"><th class="py-2 pr-3 font-medium">{{ body.head }}</th><th class="py-2 pr-3 font-medium max-sm:hidden">Écrit dans le fichier</th><th class="py-2 text-right font-medium">Personnes</th></tr>
    </thead>
    <tbody>
      <tr v-for="{ label, texts, cell } in body.rows.slice(0, shown)" :key="cell.key" class="border-b border-default last:border-0">
        <th scope="row" class="py-1.5 pr-3 text-left font-medium">
          <button type="button" class="cursor-pointer rounded-sm py-1 text-left text-highlighted underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary" @click="emit('open', cell)">{{ label }}</button>
          <span class="block font-normal break-words text-muted sm:hidden">{{ texts }}</span>
        </th>
        <td class="py-1.5 pr-3 break-words text-muted max-sm:hidden">{{ texts }}</td>
        <td class="py-1.5 text-right text-highlighted tabular-nums">{{ formatNumber(cell.count) }}</td>
      </tr>
    </tbody>
  </table>
  <template v-else>
    <ChartBox :label="`${title} : ${bars.map(({ label, cell }) => `${label} ${cell.count}`).join(', ')}`" :height="bars.length * ROW" is-horizontal :option="option" @choose="emit('open', bars[$event]!.cell)" />
    <UButton v-if="body.rows.length > BARS" class="mt-3" color="neutral" variant="subtle" @click="isTable = true">Voir les {{ formatNumber(body.rows.length) }} {{ body.more }}</UButton>
  </template>
  <UButton v-if="isTable && body.rows.length > shown" class="mt-3" color="neutral" variant="subtle" @click="shown += PAGE">Afficher la suite ({{ formatNumber(shown) }} sur {{ formatNumber(body.rows.length) }})</UButton>
</template>
