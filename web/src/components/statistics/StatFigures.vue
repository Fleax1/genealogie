<script setup lang="ts">
import type { Cell, Figure } from '../../../../core/statistics/stat-views.ts'
import { SMALL_COUNT } from '../../../../core/statistics/stat-source.ts'

/** Chiffres clés d'un cadre, toujours avec leur effectif. */
defineProps<{ figures: readonly Figure[] }>()
const emit = defineEmits<{ open: [cell: Cell] }>()
</script>

<template>
  <div class="flex flex-wrap items-start gap-x-8 gap-y-3">
    <component
      :is="figure.cell?.count ? 'button' : 'div'" v-for="(figure, rank) in figures" :key="figure.label" :type="figure.cell?.count ? 'button' : undefined"
      class="rounded-md text-left" :class="figure.cell?.count && 'group cursor-pointer focus-visible:outline-2 focus-visible:outline-primary'" @click="figure.cell?.count && emit('open', figure.cell)"
    >
      <span class="block text-sm text-muted">{{ figure.label }}</span>
      <span class="block font-semibold tracking-tight text-highlighted group-hover:text-primary" :class="rank === 0 ? 'text-3xl' : 'py-0.5 text-2xl'">{{ figure.value }}</span>
      <span class="block text-sm text-muted">{{ figure.detail }}</span>
    </component>
    <UBadge v-if="figures.some(({ count }) => count < SMALL_COUNT)" class="self-center" color="warning" variant="subtle" icon="i-lucide-triangle-alert">Petit effectif</UBadge>
  </div>
</template>
