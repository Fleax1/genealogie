<script setup lang="ts">
import { computed } from 'vue'
import type { RelativeTarget } from '../../../core/relative-choices.ts'

/** Bouton « Ajouter un proche » d'une personne. */
const props = defineProps<{ personId: number; block?: boolean; isProposal?: boolean }>()
const emit = defineEmits<{ pick: [target: RelativeTarget] }>()

const items = computed(() => {
  const item = (label: string, icon: string, target: Omit<RelativeTarget, 'of'>) => ({ label, icon, onSelect: () => emit('pick', { ...target, of: props.personId }) })
  return [
    [item('Père', 'i-lucide-user-round', { kind: 'parent', sex: 'M' }), item('Mère', 'i-lucide-user-round', { kind: 'parent', sex: 'F' })],
    [
      item('Conjoint', 'i-lucide-heart', { kind: 'partner' }),
      item('Enfant', 'i-lucide-baby', { kind: 'child' }),
      item('Frère ou sœur', 'i-lucide-users-round', { kind: 'sibling' }),
    ],
  ]
})
</script>

<template>
  <UDropdownMenu :items="items" :ui="{ content: 'min-w-48' }">
    <UButton color="neutral" variant="subtle" icon="i-lucide-user-round-plus" :size="block ? 'lg' : 'md'" :block="block">{{ isProposal ? 'Proposer un proche' : 'Ajouter un proche' }}</UButton>
  </UDropdownMenu>
</template>
