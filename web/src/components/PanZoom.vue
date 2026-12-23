<script setup lang="ts">
import { select } from 'd3-selection'
import { zoom, zoomIdentity, type ZoomTransform } from 'd3-zoom'
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

/**
 * Zone de lecture d'une image ou d'un PDF, sans barre de défilement : on glisse à la souris ou au doigt,
 * on zoome à la molette, en pinçant ou d'un double clic. Mêmes gestes que les arbres dessinés.
 */
const props = defineProps<{ label: string; /** S'ouvre en entier. Sinon, sur toute la largeur, en haut. */ isWhole?: boolean; /** Un petit contenu n'est pas étiré à la largeur. */ isNatural?: boolean }>()

const MAX_SCALE = 8
/** Un long PDF ne se réduit pas jusqu'à devenir illisible. */
const MIN_SCALE = 0.25
const STEP = 80

const frame = useTemplateRef('frame')
const layer = useTemplateRef('layer')
/** Taille de la zone, puis du contenu avant zoom. */
const size = { width: 0, height: 0, contentWidth: 0, contentHeight: 0 }
/** 1 : le contenu tient dans la largeur. */
const scale = ref(1)
const smallest = ref(1)
/** Zoom une fois le geste fini, pour redessiner un PDF plus net. */
const sharpness = ref(1)
let current: ZoomTransform = zoomIdentity
/** Vue demandée par un bouton ou à l'ouverture : refaite si la taille change, jusqu'au prochain geste. */
let aim: (() => void) | undefined = () => (props.isWhole ? whole() : place(1, 0, 0))

/** Le contenu reste au bord de la zone, ou au milieu s'il est plus petit qu'elle. */
function hold(transform: ZoomTransform): ZoomTransform {
  const { x, y, k } = transform
  const keep = (value: number, length: number, room: number) => (length <= room ? (room - length) / 2 : Math.min(0, Math.max(room - length, value)))
  const [heldX, heldY] = [keep(x, size.contentWidth * k, size.width), keep(y, size.contentHeight * k, size.height)]
  return heldX === x && heldY === y ? transform : zoomIdentity.translate(heldX, heldY).scale(k)
}
const behavior = zoom<HTMLDivElement, unknown>()
  .clickDistance(6)
  .extent(() => [[0, 0], [size.width, size.height]])
  .constrain(hold)
  .on('start', ({ sourceEvent }) => {
    if (sourceEvent) aim = undefined
  })
  .on('zoom', ({ transform }) => {
    current = transform
    scale.value = transform.k
    // Directement sur l'élément : un déplacement ne passe pas par Vue.
    layer.value!.style.transform = `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`
  })
  .on('end', () => {
    sharpness.value = Math.max(1, current.k)
  })
const selection = () => select<HTMLDivElement, unknown>(frame.value!)

function place(k: number, x: number, y: number) {
  behavior.transform(selection(), hold(zoomIdentity.translate(x, y).scale(k)))
}
function whole() {
  aim = whole
  place(smallest.value, 0, 0)
}
/** Zoome autour du milieu de la zone. */
function zoomBy(factor: number) {
  aim = undefined
  behavior.scaleBy(selection(), factor)
}
/** Amène en haut de la zone un élément du contenu, comme une page. */
function reach(element: HTMLElement) {
  aim = undefined
  place(current.k, current.x, current.y - (element.getBoundingClientRect().top - frame.value!.getBoundingClientRect().top))
}

const ARROWS: Record<string, readonly [number, number]> = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] }
function onKeydown(event: KeyboardEvent) {
  const [x, y] = ARROWS[event.key] ?? [0, 0]
  if (event.key === '+') zoomBy(1.5)
  else if (event.key === '-') zoomBy(1 / 1.5)
  // Sans rien à déplacer dans ce sens, la flèche garde son autre rôle : défiler, ou passer à l'image suivante.
  else if ((x !== 0 && size.contentWidth * current.k > size.width + 1) || (y !== 0 && size.contentHeight * current.k > size.height + 1)) {
    aim = undefined
    behavior.translateBy(selection(), x / current.k, y / current.k)
  } else return
  event.preventDefault()
  event.stopPropagation()
}

function measure() {
  const before = { ...size }
  Object.assign(size, { width: frame.value!.clientWidth, height: frame.value!.clientHeight, contentWidth: layer.value!.offsetWidth, contentHeight: layer.value!.offsetHeight })
  if (!size.width || !size.height || !size.contentWidth || !size.contentHeight) return
  smallest.value = Math.min(1, Math.max(MIN_SCALE, Math.min(size.width / size.contentWidth, size.height / size.contentHeight)))
  behavior.scaleExtent([smallest.value, MAX_SCALE])
  if (aim) return aim()
  // Le point regardé reste au milieu quand la zone change de taille, par exemple si le téléphone tourne.
  const k = Math.max(smallest.value, current.k)
  const at = (room: number, offset: number, length: number) => (length === 0 ? 0 : (room / 2 - offset) / (length * current.k))
  const [x, y] = [at(before.width, current.x, before.contentWidth), at(before.height, current.y, before.contentHeight)]
  place(k, size.width / 2 - x * size.contentWidth * k, size.height / 2 - y * size.contentHeight * k)
}
let observer: ResizeObserver | undefined
onMounted(() => {
  selection().call(behavior)
  observer = new ResizeObserver(measure)
  observer.observe(frame.value!)
  observer.observe(layer.value!)
})
onBeforeUnmount(() => observer?.disconnect())

defineExpose({ scale, smallest, maxScale: MAX_SCALE, whole, zoomBy, reach })
</script>

<template>
  <div
    ref="frame" tabindex="0" role="group" :aria-label="label" class="relative cursor-grab touch-none overflow-hidden bg-elevated select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary active:cursor-grabbing"
    @keydown="onKeydown"
  >
    <div ref="layer" class="absolute top-0 left-0 origin-top-left" :class="isNatural ? 'w-max max-w-full' : 'w-full'"><slot :sharpness="sharpness" /></div>
  </div>
</template>
