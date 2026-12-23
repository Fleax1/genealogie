<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'

/** Images d'un acte : on passe de l'une à l'autre, on agrandit et on se déplace, pour lire à côté de la transcription. */
const props = defineProps<{ images: readonly { url: string; title: string }[] }>()
const rank = ref(0)
const zoom = ref(1)
const frame = useTemplateRef('frame')
const MAX_ZOOM = 6
const current = computed(() => props.images[Math.min(rank.value, props.images.length - 1)])
watch(() => current.value?.url, () => {
  zoom.value = 1
})
/** Agrandit autour du point regardé. */
function setZoom(next: number, x = 0.5, y = 0.5) {
  const box = frame.value
  const value = Math.min(MAX_ZOOM, Math.max(1, next))
  if (!box || value === zoom.value) return
  const ratio = value / zoom.value
  const [left, top] = [box.scrollLeft + box.clientWidth * x, box.scrollTop + box.clientHeight * y]
  zoom.value = value
  requestAnimationFrame(() => box.scrollTo(left * ratio - box.clientWidth * x, top * ratio - box.clientHeight * y))
}
function onWheel(event: WheelEvent) {
  if (!event.ctrlKey && !event.metaKey) return
  event.preventDefault()
  const box = frame.value!.getBoundingClientRect()
  setZoom(zoom.value * (event.deltaY < 0 ? 1.2 : 1 / 1.2), (event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
}
// À la souris, on tire l'image. Au doigt, le navigateur le fait déjà.
let last: { x: number; y: number } | undefined
function grab(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || event.button !== 0) return
  last = { x: event.clientX, y: event.clientY }
  frame.value!.setPointerCapture(event.pointerId)
}
function drag(event: PointerEvent) {
  if (!last) return
  frame.value!.scrollBy(last.x - event.clientX, last.y - event.clientY)
  last = { x: event.clientX, y: event.clientY }
}
</script>

<template>
  <section v-if="current" aria-label="Images de l’acte" class="flex min-h-0 flex-col overflow-hidden rounded-xl ring ring-default">
    <div class="flex items-center gap-1 border-b border-default p-1.5">
      <template v-if="images.length > 1">
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-left" aria-label="Image précédente" @click="rank = (rank - 1 + images.length) % images.length" />
        <span class="text-sm text-muted tabular-nums">{{ Math.min(rank, images.length - 1) + 1 }} / {{ images.length }}</span>
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-right" aria-label="Image suivante" @click="rank = (rank + 1) % images.length" />
      </template>
      <span class="ml-auto" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-out" aria-label="Réduire" :disabled="zoom <= 1" @click="setZoom(zoom / 1.5)" />
      <span class="w-12 text-center text-sm text-muted tabular-nums">{{ Math.round(zoom * 100) }} %</span>
      <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-in" aria-label="Agrandir" :disabled="zoom >= MAX_ZOOM" @click="setZoom(zoom * 1.5)" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-external-link" aria-label="Ouvrir dans un nouvel onglet" :href="current.url" target="_blank" />
    </div>
    <div
      ref="frame" tabindex="0" role="group" aria-label="Image agrandie" class="min-h-0 flex-1 overflow-auto bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" :class="zoom > 1 && 'cursor-grab'"
      @wheel="onWheel" @pointerdown="grab" @pointermove="drag" @pointerup="last = undefined" @pointercancel="last = undefined"
    >
      <img :key="current.url" :src="current.url" :alt="current.title" loading="lazy" draggable="false" class="block max-w-none" :style="{ width: `${zoom * 100}%` }">
    </div>
  </section>
</template>
