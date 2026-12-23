<script setup lang="ts">
import { plural } from '../trees.ts'

/** Pastille d'une carte : combien de propositions attendent sur cette personne. */
defineProps<{ count: number; x: number; y: number }>()
</script>

<template>
  <g class="draft-badge" :transform="`translate(${x} ${y})`">
    <title>{{ plural(count, 'proposition') }} de Claude</title>
    <circle r="9.5" /><text text-anchor="middle" dominant-baseline="central">{{ count }}</text>
  </g>
</template>
