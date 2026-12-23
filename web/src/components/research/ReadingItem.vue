<script setup lang="ts">
import { computed } from 'vue'
import { READING_RESULT_LABELS, readingTitle, type Reading, type ReadingResult } from '../../../../core/research/journal.ts'
import { readingDate } from '../../data/journal.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import PersonLink from '../person/PersonLink.vue'

/** Une lecture du journal. */
const props = defineProps<{ tree: LoadedTree; reading: Reading }>()
defineEmits<{ edit: []; remove: [] }>()
const COLORS: Record<ReadingResult, 'neutral' | 'success' | 'warning' | 'error'> = { nothing: 'neutral', found: 'success', partial: 'warning', unavailable: 'error' }
const source = computed(() => {
  const { repository, register, callNumber, views } = props.reading
  return [repository, register, callNumber, views && `vues ${views}`].filter(Boolean).join(', ')
})
const people = computed(() => props.reading.personIds.filter((id) => props.tree.personOf.has(id)))
const goneCount = computed(() => props.reading.personIds.length - people.value.length)
</script>

<template>
  <li class="flex flex-wrap items-start gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0">
    <div class="min-w-0 flex-1 basis-64 space-y-0.5 text-sm">
      <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="text-base font-semibold break-words text-highlighted">{{ readingTitle(reading) }}</span>
        <UBadge :color="COLORS[reading.result]" variant="subtle">{{ READING_RESULT_LABELS[reading.result] }}</UBadge>
      </p>
      <p v-if="reading.place" class="break-words text-default">{{ reading.place }}</p>
      <p v-if="source" class="break-words text-muted">{{ source }}</p>
      <p class="text-default">
        <template v-if="reading.personIds.length === 0">Toute la famille cherchée</template>
        <template v-else>Pour <template v-for="(id, rank) in people" :key="id">{{ rank > 0 ? ', ' : '' }}<PersonLink :tree="tree" :person-id="id" /></template><template v-if="goneCount > 0">{{ people.length > 0 ? ' et ' : '' }}{{ goneCount === 1 ? 'une personne retirée' : `${goneCount} personnes retirées` }} de l’arbre</template></template>
      </p>
      <p v-if="reading.note" class="max-w-prose pt-1 break-words whitespace-pre-line text-default">{{ reading.note }}</p>
      <p class="text-muted">Lu le {{ readingDate(reading.readOn) }}</p>
    </div>
    <div class="flex items-start gap-1">
      <UButton v-if="reading.link" color="neutral" variant="ghost" icon="i-lucide-external-link" :to="reading.link" target="_blank" rel="noopener noreferrer">Ouvrir</UButton>
      <UButton color="neutral" :variant="reading.result === 'partial' ? 'subtle' : 'ghost'" icon="i-lucide-pencil" @click="$emit('edit')">{{ reading.result === 'partial' ? 'Reprendre' : 'Modifier' }}</UButton>
      <UButton color="neutral" variant="ghost" icon="i-lucide-trash-2" aria-label="Supprimer cette lecture" title="Supprimer cette lecture" @click="$emit('remove')" />
    </div>
  </li>
</template>
