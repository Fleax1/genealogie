<script setup lang="ts">
import { computed } from 'vue'
import type PanZoom from '../acts/PanZoom.vue'

/** Boutons d'une zone de lecture : réduire, agrandir, tout voir. Les gestes font la même chose. */
const props = defineProps<{ zone: InstanceType<typeof PanZoom> | null; /** Peu de place sur téléphone : sans le pourcentage. */ isCompact?: boolean }>()
const canShrink = computed(() => props.zone !== null && props.zone.scale > props.zone.smallest * 1.001)
</script>

<template>
  <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-out" aria-label="Réduire" :disabled="!canShrink" @click="zone?.zoomBy(1 / 1.5)" />
  <span class="w-12 text-center text-sm text-muted tabular-nums" :class="isCompact && 'max-sm:hidden'">{{ Math.round((zone?.scale ?? 1) * 100) }} %</span>
  <UButton color="neutral" variant="ghost" icon="i-lucide-zoom-in" aria-label="Agrandir" :disabled="zone !== null && zone.scale >= zone.maxScale" @click="zone?.zoomBy(1.5)" />
  <UButton color="neutral" variant="ghost" icon="i-lucide-maximize" aria-label="Tout voir" title="Tout voir" :disabled="!canShrink" @click="zone?.whole()" />
</template>
