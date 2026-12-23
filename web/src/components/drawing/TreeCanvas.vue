<script lang="ts">
/** Position par dessin : revenir d'une fiche retrouve l'arbre comme il était. */
const positions = new Map<string, { x: number; y: number; k: number }>()
const KEPT_POSITIONS = 50
</script>

<script setup lang="ts">
import { select, type Selection } from 'd3-selection'
import { zoom, zoomIdentity, type D3ZoomEvent, type ZoomTransform } from 'd3-zoom'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { isOverlapping, linePath, type Box, type TreeLine } from '../../../../core/views/tree-drawing.ts'
import { useBranchColors } from '../../ui/branch-colors.ts'

/**
 * Zone où l'on déplace et zoome un arbre, sans barre de défilement : souris, molette, doigts et flèches du clavier.
 * Seuls les éléments proches de l'écran sont dessinés.
 */
const props = defineProps<{
  /** Change quand le dessin change de sujet. */
  name: string
  label: string
  bounds: Box
  lines: readonly TreeLine[]
  /** Cartes, pour la mini-carte. */
  cards: readonly (Box & { color?: string | undefined; isMain?: boolean | undefined })[]
  /** Endroit montré en premier, et par le bouton « Recentrer ». */
  focus: Box
  /** Place de cet endroit dans la largeur de l'écran : 0,5 au milieu. */
  anchor?: number
  /** Cet endroit se place en haut : le dessin continue vers le bas. */
  isFromTop?: boolean
  /** Montré d'abord quand tout le dessin ne tient pas, si c'est lisible. */
  start?: Box | undefined
  /** Place prise en haut par des boutons, en pixels. */
  topRoom?: number
  /** Sur téléphone, un panneau couvre le bas : les boutons passent en haut. */
  isCovered?: boolean
  /** Petit dessin, montré en entier dès que possible, sans bouton par-dessus le haut ni mini-carte. */
  isBare?: boolean
  /** Le premier affichage montre tout le dessin, même quand le texte devient petit. */
  isWhole?: boolean
}>()
const emit = defineEmits<{ clear: [] }>()
defineSlots<{ default(scope: { isNear: (box: Box) => boolean; scale: number }): unknown; map?(): unknown; tools?(scope: { canvas: { zoomBy: (factor: number) => void; fit: () => void; center: () => void } }): unknown }>()

const MAX_SCALE = 2.5
/** En dessous, les cartes ne se lisent plus : le premier affichage montre alors une partie de l'arbre. */
const READABLE_SCALE = 0.62
const START_SCALE = 0.9
/** Bord de l'arbre qui reste toujours visible. */
const HOLD = 90
/** Place laissée autour de l'arbre, boutons compris. */
const marginsOf = (width: number) =>
  props.isBare ? { side: 20, top: 24, bottom: 76 } : width < 640 ? { side: 8, top: 16 + (props.topRoom ?? 0), bottom: 76 } : { side: 28, top: 24 + (props.topRoom ?? 0), bottom: 76 }
const DURATION = 420

const { colorOf } = useBranchColors()
const frame = useTemplateRef('frame')
const surface = useTemplateRef('surface')
const layer = useTemplateRef('layer')
const size = { width: 0, height: 0 }
const isReady = ref(false)
const isDragging = ref(false)

/** Partie du dessin tenue prête, plus large que l'écran, et ce que l'écran montre vraiment. */
const ready = shallowRef<Box>({ x: 0, y: 0, width: 0, height: 0 })
const view = shallowRef<Box>(ready.value)
const scale = ref(1)

const smallest = () => Math.min(0.25, fitScale())
const fitScale = (box = props.bounds) => {
  const { side, top, bottom } = marginsOf(size.width)
  const [width, height] = [Math.max(80, size.width - 2 * side), Math.max(80, size.height - top - bottom)]
  return Math.min(width / (box.width || 1), height / (box.height || 1), 1.15)
}
/** Milieu de la place libre entre les boutons. */
const freeMiddle = () => {
  const { top, bottom } = marginsOf(size.width)
  return { x: size.width / 2, y: (size.height + top - bottom) / 2 }
}

const behavior = zoom<SVGSVGElement, unknown>()
  .clickDistance(6)
  .extent(() => [[0, 0], [size.width, size.height]])
  .constrain((transform) => hold(transform))
  .on('start', (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
    if (event.sourceEvent) release()
    isDragging.value = event.sourceEvent?.type === 'mousedown'
  })
  .on('zoom', ({ transform }: D3ZoomEvent<SVGSVGElement, unknown>) => place(transform))
  .on('end', () => {
    isDragging.value = false
  })

/** L'arbre ne peut pas sortir entièrement de l'écran. */
function hold(transform: ZoomTransform): ZoomTransform {
  const { x, y, k } = transform
  const { bounds } = props
  const keep = (value: number, start: number, length: number, room: number) =>
    Math.min(room - HOLD - start * k, Math.max(HOLD - (start + length) * k, value))
  const [heldX, heldY] = [keep(x, bounds.x, bounds.width, size.width), keep(y, bounds.y, bounds.height, size.height)]
  return heldX === x && heldY === y ? transform : zoomIdentity.translate(heldX, heldY).scale(k)
}

let current: ZoomTransform = zoomIdentity
function place(transform: ZoomTransform) {
  current = transform
  const { x, y, k } = transform
  // Directement sur l'élément : un déplacement ne passe pas par Vue.
  layer.value?.setAttribute('transform', transform.toString())
  scale.value = k
  view.value = { x: -x / k, y: -y / k, width: size.width / k, height: size.height / k }
  prepare()
  positions.delete(props.name)
  positions.set(props.name, { x: view.value.x + view.value.width / 2, y: view.value.y + view.value.height / 2, k })
  for (const old of [...positions.keys()].slice(0, -KEPT_POSITIONS)) positions.delete(old)
}

function prepare() {
  const { x, y, width, height } = view.value
  const own = ready.value
  const isInside = x >= own.x && y >= own.y && x + width <= own.x + own.width && y + height <= own.y + own.height
  if (isInside && own.width < 4 * width) return
  ready.value = { x: x - width / 2, y: y - height / 2, width: 2 * width, height: 2 * height }
}

const selection = (): Selection<SVGSVGElement, unknown, null, undefined> => select(surface.value!)
const isStill = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
let animation = 0
const stop = () => cancelAnimationFrame(animation)
/** Dernière vue demandée par un bouton : refaite si la taille change, jusqu'au prochain geste. */
let aim: ((isAnimated: boolean) => void) | undefined
function release() {
  stop()
  aim = undefined
}

/** Amène un point du dessin à l'endroit voulu de l'écran. */
function show(center: { x: number; y: number }, k: number, isAnimated: boolean, at = { x: size.width / 2, y: size.height / 2 }) {
  if (!surface.value) return
  stop()
  const target = hold(zoomIdentity.translate(at.x - center.x * k, at.y - center.y * k).scale(k))
  if (!isAnimated || isStill()) {
    behavior.transform(selection(), target)
    return
  }
  const from = current
  const start = performance.now()
  const step = (now: number) => {
    const time = Math.min(1, Math.max(0, now - start) / DURATION)
    const ease = 1 - (1 - time) ** 3
    const mix = (a: number, b: number) => a + (b - a) * ease
    if (surface.value) behavior.transform(selection(), zoomIdentity.translate(mix(from.x, target.x), mix(from.y, target.y)).scale(mix(from.k, target.k)))
    if (time < 1) animation = requestAnimationFrame(step)
  }
  animation = requestAnimationFrame(step)
}

const middleOf = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 })
function fit(isAnimated = true) {
  aim = fit
  show(middleOf(props.bounds), fitScale(), isAnimated, freeMiddle())
}
/** Endroit de l'écran où se place une carte amenée par un bouton. */
const spotOf = (box: Box, k: number) => ({
  x: size.width * (box === props.focus ? (props.anchor ?? 0.5) : 0.5),
  y: props.isFromTop && box === props.focus ? marginsOf(size.width).top + 10 + (box.height * k) / 2 : freeMiddle().y,
})
/** `hasPanel` : une personne est choisie. Sur téléphone, son panneau couvre le bas de l'écran. */
function center(box = props.focus, isAnimated = true, hasPanel = false) {
  const k = Math.max(current.k, START_SCALE)
  aim = (isAnimatedAgain) => show(middleOf(box), k, isAnimatedAgain, hasPanel && size.width < 640 ? { x: size.width / 2, y: 0.43 * size.height } : spotOf(box, k))
  aim(isAnimated)
}
/** Montre cette partie du dessin en entier, tant qu'elle reste lisible. */
function frameOn(box: Box, isAnimated = true) {
  aim = (isAnimatedAgain) => show(middleOf(box), Math.max(READABLE_SCALE, Math.min(fitScale(box), Math.max(current.k, START_SCALE))), isAnimatedAgain, freeMiddle())
  aim(isAnimated)
}
function restart(isAnimated: boolean) {
  behavior.scaleExtent([smallest(), MAX_SCALE])
  aim = restart
  if (props.isWhole || fitScale() >= (props.isBare ? 0.3 : READABLE_SCALE)) show(middleOf(props.bounds), fitScale(), isAnimated, freeMiddle())
  else if (props.start && fitScale(props.start) >= READABLE_SCALE) show(middleOf(props.start), fitScale(props.start), isAnimated, freeMiddle())
  else show(middleOf(props.focus), START_SCALE, isAnimated, spotOf(props.focus, START_SCALE))
}
const zoomBy = (factor: number) => {
  release()
  const k = Math.min(MAX_SCALE, Math.max(smallest(), current.k * factor))
  show(middleOf(view.value), k, true)
}

function onKeydown(event: KeyboardEvent) {
  const step = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[event.key]
  if (step) {
    event.preventDefault()
    release()
    behavior.translateBy(selection(), step[0]! / current.k, step[1]! / current.k)
  } else if (event.key === '+') zoomBy(1.3)
  else if (event.key === '-') zoomBy(1 / 1.3)
  else if (event.key === 'Escape') emit('clear')
}

/** Une carte atteinte au clavier revient à l'écran. */
function onFocusin({ target }: FocusEvent) {
  if (!(target instanceof SVGGElement) || !target.matches(':focus-visible')) return
  const [card, screen] = [target.getBoundingClientRect(), frame.value!.getBoundingClientRect()]
  const isVisible = card.left >= screen.left && card.right <= screen.right && card.top >= screen.top && card.bottom <= screen.bottom
  const [x, y] = [card.left + card.width / 2 - screen.left, card.top + card.height / 2 - screen.top]
  if (isVisible) return
  release()
  show({ x: (x - current.x) / current.k, y: (y - current.y) / current.k }, current.k, false)
}

const map = useTemplateRef('map')
/** Un seul tracé par couleur : la mini-carte d'un grand arbre reste légère. */
const mapShapes = computed(() => {
  const paths = new Map<string, string[]>()
  for (const { x, y, width, height, color, isMain } of props.cards) {
    const fill = isMain ? 'var(--ui-primary)' : (color ?? 'var(--ui-border-accented)')
    const [w, h] = [width - 28, height - 28]
    const path = `M${x + 14} ${y}h${w}a14 14 0 0 1 14 14v${h}a14 14 0 0 1-14 14h${-w}a14 14 0 0 1-14-14v${-h}a14 14 0 0 1 14-14z`
    const list = paths.get(fill)
    if (list) list.push(path)
    else paths.set(fill, [path])
  }
  return [...paths].map(([fill, list]) => [fill, list.join('')] as const)
})
function onMap(event: PointerEvent) {
  if (event.type === 'pointerdown') map.value!.setPointerCapture(event.pointerId)
  else if (event.buttons === 0) return
  release()
  const matrix = map.value!.getScreenCTM()
  if (matrix) show(new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()), current.k, false)
}

const isNear = (box: Box) => isOverlapping(box, ready.value)
const shownLines = computed(() =>
  props.lines
    .filter(({ points }) => {
      const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
      const [x, y] = [Math.min(...xs), Math.min(...ys)]
      return isNear({ x, y, width: Math.max(...xs) - x + 1, height: Math.max(...ys) - y + 1 })
    })
    .map(({ points, branch, isDashed, isDraft }) => ({ path: linePath(points), color: isDraft ? 'var(--tree-draft)' : colorOf(branch), isDashed, isDraft }))
    // Les traits colorés passent au-dessus des autres.
    .toSorted((a, b) => Number(Boolean(a.color)) - Number(Boolean(b.color))),
)

function measure() {
  const { width, height } = frame.value!.getBoundingClientRect()
  Object.assign(size, { width, height })
}
let observer: ResizeObserver | undefined
onMounted(() => {
  measure()
  selection().call(behavior).on('dblclick.zoom', null)
  behavior.scaleExtent([smallest(), MAX_SCALE])
  const known = positions.get(props.name)
  if (known) show(known, known.k, false)
  else restart(false)
  isReady.value = true
  observer = new ResizeObserver(() => {
    const before = { ...size }
    const middle = middleOf(view.value)
    measure()
    if (size.width === before.width && size.height === before.height) return
    behavior.scaleExtent([smallest(), MAX_SCALE])
    if (aim) aim(false)
    else show(middle, current.k, false)
  })
  observer.observe(frame.value!)
})
onBeforeUnmount(() => {
  stop()
  observer?.disconnect()
})
watch(() => props.name, () => restart(true), { flush: 'post' })

defineExpose({ center, frameOn })
</script>

<template>
  <div ref="frame" class="absolute inset-0 overflow-hidden" @keydown="onKeydown" @focusin="onFocusin">
    <svg
      ref="surface"
      class="tree-surface size-full touch-none select-none"
      :class="{ 'cursor-grabbing': isDragging, 'cursor-grab': !isDragging }"
      role="group"
      tabindex="0"
      :aria-label="label"
      @click.self="emit('clear')"
    >
      <defs><clipPath id="family-band"><rect width="6" height="400" /></clipPath></defs>
      <g ref="layer" :class="{ 'is-still': !isReady }">
        <g class="tree-lines">
          <path v-for="(line, index) in shownLines" :key="index" :d="line.path" :style="line.color && { stroke: line.color, strokeWidth: 2.5 }" :stroke-dasharray="line.isDraft ? '1 6' : line.isDashed ? '4 5' : undefined" :data-draft="line.isDraft || undefined" />
        </g>
        <slot :is-near="isNear" :scale="scale" />
      </g>
    </svg>

    <div class="pointer-events-none absolute inset-x-3 flex justify-between gap-2 *:pointer-events-auto md:inset-x-4 md:bottom-4 md:justify-start" :class="isCovered ? 'max-md:top-(--top)' : 'max-md:bottom-3.5'" :style="{ '--top': `${(topRoom ?? 0) + 12}px` }">
      <div class="tree-float flex h-12 items-center gap-0.5 p-1" :class="!isBare && 'max-md:hidden'">
        <UButton color="neutral" variant="ghost" icon="i-lucide-minus" size="lg" aria-label="Dézoomer" @click="zoomBy(1 / 1.3)" />
        <UButton color="neutral" variant="ghost" icon="i-lucide-plus" size="lg" aria-label="Zoomer" @click="zoomBy(1.3)" />
        <span class="mx-1 h-6 border-l border-default" />
        <UButton color="neutral" variant="ghost" icon="i-lucide-maximize" size="lg" aria-label="Tout voir" title="Tout voir" @click="fit()" />
        <UButton color="neutral" variant="ghost" icon="i-lucide-locate-fixed" size="lg" aria-label="Recentrer" title="Recentrer" @click="center()" />
      </div>
      <slot name="tools" :canvas="{ zoomBy, fit, center }" />
    </div>

    <svg
      v-if="!isBare"
      ref="map"
      class="tree-float absolute right-4 bottom-4 hidden h-28 w-52 cursor-pointer touch-none p-2 lg:block"
      :viewBox="`${bounds.x} ${bounds.y} ${bounds.width || 1} ${bounds.height || 1}`"
      aria-hidden="true"
      data-testid="mini-map"
      @pointerdown="onMap"
      @pointermove="onMap"
    >
      <slot name="map" />
      <path v-for="[fill, path] in mapShapes" :key="fill" :d="path" :style="{ fill }" />
      <rect class="fill-primary/10 stroke-primary" :x="view.x" :y="view.y" :width="view.width" :height="view.height" rx="14" stroke-width="1.5" vector-effect="non-scaling-stroke" />
    </svg>
  </div>
</template>
