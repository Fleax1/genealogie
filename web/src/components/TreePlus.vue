<script setup lang="ts">
/** « +2 » à côté d'une carte : des proches connus, pas encore dessinés. `x` et `y` : son milieu. */
defineProps<{ count: number; x: number; y: number; label: string }>()
defineEmits<{ open: [] }>()
</script>

<template>
  <g class="tree-plus" role="button" tabindex="0" :aria-label="label" :transform="`translate(${x} ${y})`" @click="$emit('open')" @keydown.enter.prevent="$emit('open')" @keydown.space.prevent="$emit('open')">
    <title>{{ label }}</title>
    <!-- Plus large que le dessin, pour le doigt. -->
    <circle class="reach" r="24" />
    <rect x="-16" y="-14" width="32" height="28" rx="14" />
    <text text-anchor="middle" dominant-baseline="central">+{{ count }}</text>
  </g>
</template>
