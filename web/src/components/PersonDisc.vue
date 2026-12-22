<script setup lang="ts">
import { computed } from 'vue'
import type { CompactPerson } from '../../../core/compact.ts'
import { initials } from '../../../core/names.ts'

/** Portrait rond d'une carte. Les initiales tiennent la place d'une photo. */
const props = defineProps<{ person?: Pick<CompactPerson, 'given' | 'surname' | 'isHidden'> | undefined; sex?: string | undefined; cx: number; cy: number; r: number }>()
const text = computed(() => (props.person ? initials(props.person) : '?'))
</script>

<template>
  <g class="disc" :data-sex="person ? sex : undefined" :class="!person && 'is-unknown'">
    <circle :cx="cx" :cy="cy" :r="r" />
    <!-- Une silhouette pour une personne vivante masquée. -->
    <path v-if="person?.isHidden" class="silhouette" :transform="`translate(${cx} ${cy}) scale(${r / 29})`" d="M0 -14a7.5 7.5 0 1 1 0 15a7.5 7.5 0 0 1 0 -15zM-14 16.5c0-8 6-12 14-12s14 4 14 12z" />
    <text v-else :x="cx" :y="cy" :font-size="r * 0.7" text-anchor="middle" dominant-baseline="central">{{ text }}</text>
  </g>
</template>
