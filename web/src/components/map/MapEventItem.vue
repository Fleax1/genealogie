<script setup lang="ts">
import { computed } from 'vue'
import { formatDate } from '../../../../core/dates/date-format.ts'
import type { PathStep } from '../../../../core/places/map-events.ts'
import { KIND_LOOKS, stepLabel } from '../../ui/map.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import PersonLink from '../person/PersonLink.vue'

/** Un événement situé : sa date, ce que c'est, et les personnes concernées. */
const props = defineProps<{ tree: LoadedTree; event: PathStep; /** Personne dont c'est le parcours : son nom n'est pas répété. */ ownId?: number }>()
const people = computed(() => props.event.ids.filter((id) => id !== props.ownId))
const when = computed(() => (props.event.date ? formatDate(props.event.date) : (props.event.phrase ?? 'sans date')))
</script>

<template>
  <div class="flex gap-3">
    <UIcon :name="KIND_LOOKS[event.kind].icon" class="mt-0.5 size-4 shrink-0 text-muted" />
    <div class="min-w-0 text-sm">
      <p class="text-muted"><span class="font-medium text-default">{{ stepLabel(event) }}</span>, {{ when }}</p>
      <p v-if="people.length > 0" class="break-words">
        <template v-if="ownId !== undefined && event.kind === 'marriage'">avec </template>
        <template v-for="(id, rank) in people" :key="id"><template v-if="rank > 0"> et </template><PersonLink :tree="tree" :person-id="id" /></template>
      </p>
    </div>
  </div>
</template>
