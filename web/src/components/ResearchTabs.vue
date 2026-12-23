<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue'
import { useRoute } from 'vue-router'
import { useJournal } from '../journal.ts'

/** Écrans de la recherche en archives. Le journal et les énigmes ne sont montrés qu'au propriétaire. */
const props = defineProps<{ treeId: number }>()
const route = useRoute()
const { isMine } = useJournal(() => props.treeId)
const tabs = computed(() => [
  { name: 'research', label: 'Prochains actes', icon: 'i-lucide-compass' },
  { name: 'missing-acts', label: 'Actes manquants', icon: 'i-lucide-file-search' },
  ...(isMine.value ? [{ name: 'journal', label: 'Journal', icon: 'i-lucide-notebook-pen' }, { name: 'cases', label: 'Énigmes', icon: 'i-lucide-puzzle' }] : []),
])
// Sur un petit téléphone, l'onglet ouvert peut être hors de l'écran.
const strip = useTemplateRef('strip')
onMounted(() => strip.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
</script>

<template>
  <nav ref="strip" aria-label="Recherche en archives" class="-mx-4 flex gap-0.5 sm:gap-1 overflow-x-auto px-4 sm:mx-0 sm:w-fit sm:rounded-lg sm:bg-elevated/60 sm:p-1">
    <UButton
      v-for="{ name, label, icon } in tabs" :key="name" class="shrink-0 max-sm:px-1.5" :color="route.name === name ? 'primary' : 'neutral'" :variant="route.name === name ? 'subtle' : 'ghost'" :icon="icon"
      :ui="{ leadingIcon: 'max-sm:hidden' }" :to="{ name, params: { treeId } }" :aria-current="route.name === name ? 'page' : undefined"
    >
      {{ label }}
    </UButton>
  </nav>
</template>
