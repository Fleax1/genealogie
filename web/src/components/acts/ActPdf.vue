<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import PanZoom from './PanZoom.vue'
import ZoomButtons from '../drawing/ZoomButtons.vue'

/** Acte en PDF, lu sur place. Il ne se charge qu'à l'approche de l'écran : une page peut en montrer plusieurs. */
const props = defineProps<{ url: string }>()
// Le lecteur de PDF est lourd : il n'arrive qu'au premier besoin.
const PdfPreview = defineAsyncComponent(() => import('./PdfPreview.vue'))

const frame = useTemplateRef('frame')
const content = shallowRef<ArrayBuffer>()
const isBroken = ref(false)
const zone = useTemplateRef('zone')
const count = ref(0)
const number = ref(1)
/** Un PDF de plusieurs pages se feuillette aussi, sans le glisser de bout en bout. */
function turn(step: number) {
  number.value = Math.min(count.value, Math.max(1, number.value + step))
  const page = frame.value?.querySelectorAll('figure')[number.value - 1]
  if (page) zone.value?.reach(page)
}
let observer: IntersectionObserver | undefined
async function read() {
  try {
    const response = await fetch(props.url)
    if (!response.ok) throw new Error('PDF absent')
    content.value = await response.arrayBuffer()
  } catch {
    isBroken.value = true
  }
}
onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return
    observer?.disconnect()
    void read()
  }, { rootMargin: '600px' })
  observer.observe(frame.value!)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <section ref="frame" aria-label="PDF de l’acte" class="flex min-h-0 flex-col overflow-hidden rounded-xl bg-default ring ring-default">
    <div class="flex items-center gap-1 border-b border-default p-1.5">
      <template v-if="count > 1">
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-left" aria-label="Page précédente" :disabled="number === 1" @click="turn(-1)" />
        <span class="text-sm text-muted tabular-nums">{{ number }} / {{ count }}</span>
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-right" aria-label="Page suivante" :disabled="number === count" @click="turn(1)" />
      </template>
      <span v-else class="pl-1.5 text-sm text-muted">PDF</span>
      <span class="ml-auto" />
      <ZoomButtons v-if="content && !isBroken" :zone="zone" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-external-link" aria-label="Ouvrir dans un nouvel onglet" :href="url" target="_blank" />
    </div>
    <p v-if="isBroken" class="p-4 text-sm text-default">Ce PDF ne s’affiche pas ici. Ouvre-le dans un nouvel onglet.</p>
    <PanZoom v-else-if="content" v-slot="{ sharpness }" ref="zone" label="Pages du PDF, à glisser et à zoomer" class="min-h-0 flex-1">
      <PdfPreview :content="content" :is-real-size="false" :sharpness="sharpness" @pages="count = $event" @failed="isBroken = true" />
    </PanZoom>
    <p v-else class="p-4 text-sm text-muted">Chargement…</p>
  </section>
</template>
