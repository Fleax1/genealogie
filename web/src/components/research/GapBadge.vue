<script setup lang="ts">
import { gapText } from '../../data/missing.ts'

/** Pastille d'une carte : combien d'informations manquent. */
defineProps<{ gaps: string[]; x: number; y: number }>()
</script>

<template>
  <g class="gap-badge" :transform="`translate(${x} ${y})`">
    <title>{{ gapText(gaps) }}</title>
    <circle r="9.5" /><text text-anchor="middle" dominant-baseline="central">{{ gaps.length }}</text>
  </g>
</template>
