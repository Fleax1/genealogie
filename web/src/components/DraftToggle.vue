<script setup lang="ts">
import { areDraftsShown } from '../drafts.ts'

/** Montre ou masque d'un geste tout ce que Claude propose. Absent s'il n'y a rien à trancher. */
defineProps<{ count: number }>()
</script>

<template>
  <div v-if="count > 0" class="tree-float p-1">
    <UButton
      :color="areDraftsShown ? 'primary' : 'neutral'" :variant="areDraftsShown ? 'subtle' : 'ghost'" size="lg" icon="i-lucide-square-dashed"
      aria-label="Montrer les propositions de Claude" :title="areDraftsShown ? 'Masquer les propositions de Claude' : 'Montrer les propositions de Claude'" :aria-pressed="areDraftsShown" @click="areDraftsShown = !areDraftsShown"
    >
      <span class="max-xl:hidden">Propositions</span>
    </UButton>
  </div>
</template>
