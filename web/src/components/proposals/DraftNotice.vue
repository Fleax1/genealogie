<script setup lang="ts">
import type { DraftProposal } from '../../../../core/tree/drafts.ts'
import { areDraftsShown } from '../../data/drafts.ts'
import { plural } from '../../data/trees.ts'

/** En tête d'une fiche : ce qui est proposé sur elle, et de quoi le masquer partout. */
defineProps<{ proposals: readonly DraftProposal[] }>()
defineEmits<{ review: [] }>()
const LISTED = 3
</script>

<template>
  <section v-if="areDraftsShown && proposals.length > 0" class="draft-box rounded-xl p-4" aria-label="Propositions">
    <h3 class="font-semibold text-highlighted">{{ plural(proposals.length, 'proposition') }} en attente</h3>
    <ul class="mt-1 text-sm text-default">
      <li v-for="{ id, title } in proposals.slice(0, LISTED)" :key="id" class="break-words">{{ title }}</li>
      <li v-if="proposals.length > LISTED" class="text-muted">et {{ plural(proposals.length - LISTED, 'autre') }}</li>
    </ul>
    <div class="mt-3 flex flex-wrap gap-2">
      <UButton icon="i-lucide-square-dashed" @click="$emit('review')">Examiner</UButton>
      <UButton color="neutral" variant="ghost" @click="areDraftsShown = false">Masquer les propositions</UButton>
    </div>
  </section>
  <p v-else-if="!areDraftsShown"><UButton color="neutral" variant="ghost" icon="i-lucide-square-dashed" class="-ml-2.5" @click="areDraftsShown = true">Montrer les propositions</UButton></p>
</template>
