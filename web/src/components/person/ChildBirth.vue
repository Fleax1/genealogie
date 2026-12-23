<script setup lang="ts">
import { computed } from 'vue'
import { splitDate } from '../../../../core/dates/date-format.ts'
import type { LifeStep as Step } from '../../../../core/tree/life-line.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import LifeStep from './LifeStep.vue'

/** Naissance d'un enfant, dans la vie de son parent. */
const props = defineProps<{ tree: LoadedTree; step: Extract<Step, { kind: 'child' }> }>()
const date = computed(() => splitDate(props.step.date))
const line = computed(() => [date.value.text, props.step.place].filter(Boolean).join(', '))
</script>

<template>
  <LifeStep :year="date.year" is-relative>
    <p class="font-medium text-default">
      <RouterLink :to="{ name: 'person', params: { treeId: tree.treeId, personId: step.personId } }" class="rounded-sm hover:text-primary hover:underline">{{ step.title }}</RouterLink><span v-if="date.isSplit" class="sr-only">, {{ date.year }}</span>
    </p>
    <p v-if="line" class="break-words text-muted">{{ line.charAt(0).toUpperCase() + line.slice(1) }}</p>
  </LifeStep>
</template>
