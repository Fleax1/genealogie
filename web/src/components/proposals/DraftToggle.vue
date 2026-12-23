<script setup lang="ts">
import { areDraftsShown } from '../../data/drafts.ts'

/** Montre ou masque d'un geste tout ce qui est proposé. Absent s'il n'y a rien. */
defineProps<{ count: number }>()
</script>

<template>
  <div v-if="count > 0" class="tree-float p-1">
    <UButton
      :color="areDraftsShown ? 'primary' : 'neutral'" :variant="areDraftsShown ? 'subtle' : 'ghost'" size="lg" icon="i-lucide-square-dashed"
      aria-label="Montrer les propositions" :title="areDraftsShown ? 'Masquer les propositions' : 'Montrer les propositions'" :aria-pressed="areDraftsShown" @click="areDraftsShown = !areDraftsShown"
    >
      <span class="max-xl:hidden">Propositions</span>
    </UButton>
  </div>
</template>
