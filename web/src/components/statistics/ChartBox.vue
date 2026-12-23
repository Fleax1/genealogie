<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { createChart, readColors, type ChartColors, type EChartsCoreOption, type EChartsType } from '../../ui/chart.ts'

/** Un graphique ECharts à la taille de sa place, aux couleurs du thème. Un tableau à côté donne les mêmes nombres au clavier. */
const props = defineProps<{
  label: string
  height: number
  /** Vrai si les barres sont couchées. */
  isHorizontal?: boolean
  option: (colors: ChartColors, width: number) => EChartsCoreOption
}>()
/** Rang de la barre touchée, et série si une partie précise de la barre est visée. */
const emit = defineEmits<{ choose: [rank: number, series: string | undefined] }>()

const box = useTemplateRef('box')
let chart: EChartsType | undefined
let size: ResizeObserver | undefined
let theme: MutationObserver | undefined

const draw = (isAnimated = false) => chart?.setOption({ animation: isAnimated, animationDuration: 350, textStyle: { fontFamily: getComputedStyle(box.value!).fontFamily }, ...props.option(readColors(box.value!), box.value!.clientWidth) }, { notMerge: true })
let isDrawn = false
/** Les barres s'élèvent au premier dessin seulement : un simple changement de taille ne les fait pas bouger. */
function resize() {
  chart?.resize({ height: props.height })
  draw(!isDrawn)
  isDrawn = true
}

/** Rang de la bande sous le pointeur. Une petite barre se touche donc aussi facilement qu'une grande. */
function rankAt(x: number, y: number): number | undefined {
  const at = chart!.convertFromPixel('grid', [x, y])
  const rank = at?.[props.isHorizontal ? 1 : 0]
  return rank !== undefined && Number.isInteger(rank) ? rank : undefined
}

onMounted(() => {
  chart = createChart(box.value!)
  chart.on('click', ({ componentType, dataIndex, seriesId }) => {
    if (componentType === 'series') emit('choose', dataIndex, seriesId)
  })
  chart.getZr().on('click', ({ target, offsetX, offsetY }) => {
    const rank = target ? undefined : rankAt(offsetX, offsetY)
    if (rank !== undefined) emit('choose', rank, undefined)
  })
  chart.getZr().on('mousemove', ({ offsetX, offsetY }) => chart!.getZr().setCursorStyle(rankAt(offsetX, offsetY) === undefined ? 'default' : 'pointer'))
  // Appelé une première fois dès le départ : c'est lui qui dessine.
  size = new ResizeObserver(resize)
  size.observe(box.value!)
  theme = new MutationObserver(() => draw())
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
})
watch(() => [props.option, props.height], resize)
onBeforeUnmount(() => {
  size?.disconnect()
  theme?.disconnect()
  chart?.dispose()
})
</script>

<template>
  <div ref="box" class="chart-box w-full" role="img" :aria-label="label" :style="{ height: `${height}px` }" />
</template>
