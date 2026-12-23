<script setup lang="ts">
import { computed } from 'vue'
import type { RelativeTarget } from '../../../../core/edit/relative-choices.ts'
import { relativeActions } from '../../ui/actions.ts'

/** Bouton « Ajouter un proche » d'une personne. */
const props = defineProps<{ personId: number; block?: boolean; isProposal?: boolean }>()
const emit = defineEmits<{ pick: [target: RelativeTarget] }>()

const items = computed(() => {
  const actions = relativeActions(props.personId, (target) => emit('pick', target))
  return [actions.slice(0, 2), actions.slice(2)]
})
</script>

<template>
  <UDropdownMenu :items="items" :ui="{ content: 'min-w-48' }">
    <UButton color="neutral" :variant="block ? 'subtle' : 'ghost'" icon="i-lucide-user-round-plus" :size="block ? 'lg' : 'md'" :block="block">{{ isProposal ? 'Proposer un proche' : 'Ajouter un proche' }}</UButton>
  </UDropdownMenu>
</template>
