<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Media } from '../../../core/person-details.ts'
import { mediaUrl } from '../api.ts'
import { mediaKey } from '../media-viewer.ts'

const props = defineProps<{ treeId: number; images: Media[] }>()
const current = defineModel<Media | undefined>('current', { required: true })

const isOpen = computed({
  get: () => current.value !== undefined,
  set: (value) => {
    if (!value) current.value = undefined
  },
})
const rank = computed(() => props.images.findIndex((one) => current.value && mediaKey(one) === mediaKey(current.value)))
const isZoomed = ref(false)
watch(current, () => {
  isZoomed.value = false
})
function move(step: number) {
  const { length } = props.images
  if (length > 1) current.value = props.images[(rank.value + step + length) % length]
}
</script>

<template>
  <UModal v-model:open="isOpen" fullscreen :title="current?.title ?? ''" :ui="{ header: 'sr-only', body: 'p-0 sm:p-0 flex flex-col min-h-0 overflow-hidden' }" :close="false">
    <template #description>Image de la fiche</template>
    <template #body>
      <div v-if="current" class="flex min-h-0 flex-1 flex-col" @keydown.left="move(-1)" @keydown.right="move(1)">
        <div class="flex items-center gap-1 border-b border-default p-2 sm:gap-2">
          <p class="min-w-0 flex-1 truncate px-2 font-medium text-highlighted" aria-hidden="true">{{ current.title }}</p>
          <template v-if="images.length > 1">
            <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-left" aria-label="Image précédente" @click="move(-1)" />
            <span class="shrink-0 text-sm text-muted tabular-nums">{{ rank + 1 }} / {{ images.length }}</span>
            <UButton color="neutral" variant="ghost" icon="i-lucide-chevron-right" aria-label="Image suivante" @click="move(1)" />
          </template>
          <UButton color="neutral" variant="ghost" :icon="isZoomed ? 'i-lucide-zoom-out' : 'i-lucide-zoom-in'" :aria-label="isZoomed ? 'Voir l’image entière' : 'Voir en taille réelle'" @click="isZoomed = !isZoomed" />
          <UButton color="neutral" variant="ghost" icon="i-lucide-external-link" aria-label="Ouvrir dans un nouvel onglet" :href="mediaUrl(treeId, current)" target="_blank" />
          <UButton color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Fermer l’image" @click="isOpen = false" />
        </div>
        <div class="flex min-h-0 flex-1 overflow-auto bg-elevated">
          <img
            :key="mediaKey(current)"
            :src="mediaUrl(treeId, current)"
            :alt="current.title"
            class="m-auto"
            :class="isZoomed ? 'max-w-none cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in object-contain'"
            @click="isZoomed = !isZoomed"
          >
        </div>
      </div>
    </template>
  </UModal>
</template>
