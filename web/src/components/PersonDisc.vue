<script setup lang="ts">
import { computed } from 'vue'
import { initials } from '../../../core/names.ts'

/** Portrait rond d'une carte. Les initiales tiennent la place d'une photo. */
const props = defineProps<{ person?: { given: string; surname: string } | undefined; sex?: string | undefined; cx: number; cy: number; r: number }>()
const text = computed(() => (props.person ? initials(props.person) : '?'))
</script>

<template>
  <g class="disc" :data-sex="person ? sex : undefined" :class="!person && 'is-unknown'">
    <circle :cx="cx" :cy="cy" :r="r" />
    <text :x="cx" :y="cy" :font-size="r * 0.7" text-anchor="middle" dominant-baseline="central">{{ text }}</text>
  </g>
</template>
