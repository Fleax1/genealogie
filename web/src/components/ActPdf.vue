<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'

/** Acte en PDF, lu sur place. Il ne se charge qu'à l'approche de l'écran : une page peut en montrer plusieurs. */
const props = defineProps<{ url: string }>()
// Le lecteur de PDF est lourd : il n'arrive qu'au premier besoin.
const PdfPreview = defineAsyncComponent(() => import('./PdfPreview.vue'))

const frame = useTemplateRef('frame')
const content = shallowRef<ArrayBuffer>()
const isBroken = ref(false)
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
  <section ref="frame" aria-label="PDF de l’acte" class="flex min-h-0 flex-col overflow-hidden rounded-xl ring ring-default">
    <div class="flex items-center justify-between gap-2 border-b border-default p-1.5 pl-3">
      <span class="text-sm text-muted">PDF</span>
      <UButton color="neutral" variant="ghost" icon="i-lucide-external-link" :href="url" target="_blank">Ouvrir</UButton>
    </div>
    <div tabindex="0" role="group" aria-label="Pages du PDF" class="min-h-0 flex-1 overflow-auto bg-elevated p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary">
      <p v-if="isBroken" class="p-4 text-sm text-default">Ce PDF ne s’affiche pas ici. Essaie « Ouvrir ».</p>
      <PdfPreview v-else-if="content" :content="content" :is-real-size="false" @failed="isBroken = true" />
      <p v-else class="p-4 text-sm text-muted">Chargement…</p>
    </div>
  </section>
</template>
