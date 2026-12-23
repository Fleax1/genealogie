<script setup lang="ts">
import type { TreeColor } from '../../../../core/tree/trees.ts'

defineProps<{ color: TreeColor }>()

// Classes écrites en entier : Tailwind ne génère que celles qu'il trouve dans le code.
const classes: Record<TreeColor, string> = {
  teal: 'bg-teal-500',
  blue: 'bg-blue-500',
  violet: 'bg-violet-500',
  pink: 'bg-pink-500',
  red: 'bg-red-500',
  orange: 'bg-orange-500',
  green: 'bg-green-500',
  stone: 'bg-stone-500',
}
</script>

<template>
  <span class="inline-block size-3 shrink-0 rounded-full" :class="classes[color]" aria-hidden="true" />
</template>
