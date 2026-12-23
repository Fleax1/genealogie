<script setup lang="ts">
import { computed } from 'vue'
import { tooltipBox, type ChartColors } from '../../ui/chart.ts'
import type { Body, Cell } from '../../../../core/statistics/stat-views.ts'
import { formatNumber, plural } from '../../data/trees.ts'
import ChartBox from './ChartBox.vue'

/** Barres debout, dans un ordre qui a un sens : mois, nombre d'enfants, durée. */
const props = defineProps<{ title: string; body: Extract<Body, { kind: 'bars' }> }>()
const emit = defineEmits<{ open: [cell: Cell] }>()
/** En dessous de cette place par barre, seul le nom court tient. */
const LABEL_WIDTH = 72

const option = computed(() => {
  const { bars, unit } = props.body
  return (colors: ChartColors, width: number) => ({
    grid: { left: 0, right: 8, top: 22, bottom: 0, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    xAxis: {
      type: 'category', data: bars.map(({ label, short }) => (short && width / bars.length < LABEL_WIDTH ? short : label)), axisTick: { show: false }, axisLine: { lineStyle: { color: colors.line } },
      axisLabel: { color: colors.muted, fontSize: 11, hideOverlap: true },
    },
    yAxis: { type: 'value', minInterval: 1, splitNumber: 4, axisLabel: { color: colors.muted, fontSize: 11 }, splitLine: { lineStyle: { color: colors.line } } },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { opacity: 0.4 } }, confine: true, backgroundColor: colors.surface, borderColor: colors.line, padding: 10,
      formatter: (points: { dataIndex: number }[]) => {
        const { label, cell } = bars[points[0]!.dataIndex]!
        return tooltipBox(label, [{ value: plural(cell.count, unit), label: '' }])
      },
    },
    series: [{
      id: 'bars', type: 'bar', data: bars.map(({ cell }) => cell.count), barMaxWidth: 32, barCategoryGap: '20%', itemStyle: { color: colors.primary, borderRadius: [4, 4, 0, 0] },
      label: { show: true, position: 'top', color: colors.text, fontWeight: 600, fontSize: 11, formatter: ({ value }: { value: number }) => (value ? formatNumber(value) : '') },
    }],
  })
})
const choose = (rank: number) => {
  const cell = props.body.bars[rank]?.cell
  if (cell?.count) emit('open', cell)
}
</script>

<template>
  <ChartBox :label="`${title} : ${body.bars.map(({ label, cell }) => `${label} ${cell.count}`).join(', ')}`" :height="210" :option="option" @choose="choose" />
</template>
