<script setup lang="ts">
import { areDraftsShown } from '../../data/drafts.ts'
import { isSpotlit } from '../../data/missing.ts'
import BranchChoices from './BranchChoices.vue'

/** Contenu de « Affichage ». Les réglages propres à un écran viennent au milieu. */
defineProps<{ hasBranches?: boolean | undefined; count: number }>()
defineSlots<{ default?(): unknown }>()
</script>

<template>
  <div class="space-y-4">
    <BranchChoices v-if="hasBranches" />
    <slot />
    <USwitch v-model="isSpotlit" class="flex-row-reverse justify-between" :ui="{ wrapper: 'ms-0' }" label="Ce qui manque" description="Un nombre sur chaque fiche incomplète" />
    <USwitch v-if="count > 0" v-model="areDraftsShown" class="flex-row-reverse justify-between" :ui="{ wrapper: 'ms-0' }" label="Propositions" :description="count === 1 ? 'Une attend ta décision' : `${count} attendent ta décision`" />
  </div>
</template>
