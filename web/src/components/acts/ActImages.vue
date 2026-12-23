<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import PanZoom from './PanZoom.vue'
import ZoomButtons from '../drawing/ZoomButtons.vue'

/** Images d'un acte : on passe de l'une à l'autre, on agrandit et on se déplace, pour lire à côté de la transcription. */
const props = defineProps<{ images: readonly { url: string; title: string }[] }>()
const rank = ref(0)
const zone = useTemplateRef('zone')
const current = computed(() => props.images[Math.min(rank.value, props.images.length - 1)])
</script>

<template>
  <section v-if="current" aria-label="Images de l’acte" class="flex min-h-0 flex-col overflow-hidden rounded-xl bg-default ring ring-default">
    <div class="flex items-center gap-1 border-b border-default p-1.5">
      <template v-if="images.length > 1">
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-left" aria-label="Image précédente" @click="rank = (rank - 1 + images.length) % images.length" />
        <span class="text-sm text-muted tabular-nums">{{ Math.min(rank, images.length - 1) + 1 }} / {{ images.length }}</span>
        <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-right" aria-label="Image suivante" @click="rank = (rank + 1) % images.length" />
      </template>
      <span class="ml-auto" />
      <ZoomButtons :zone="zone" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-external-link" aria-label="Ouvrir dans un nouvel onglet" :href="current.url" target="_blank" />
    </div>
    <PanZoom :key="current.url" ref="zone" label="Image de l’acte, à glisser et à zoomer" class="min-h-0 flex-1">
      <img :src="current.url" :alt="current.title" loading="lazy" draggable="false" class="block w-full">
    </PanZoom>
  </section>
</template>
