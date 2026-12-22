<script lang="ts">
/** Dernière personne au centre de la vue famille, par arbre : l'onglet y revient. */
const lastCenters = new Map<number, string>()
</script>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import FilterButton from './FilterButton.vue'

/** Écrans d'un arbre, toujours au même endroit. */
const props = defineProps<{ treeId: number }>()
const route = useRoute()

watch(() => route.fullPath, () => {
  if (route.name === 'family' && route.params.personId) lastCenters.set(props.treeId, String(route.params.personId))
}, { immediate: true })

const tabs = computed(() => {
  // Depuis une fiche, la vue famille s'ouvre sur cette personne.
  const personId = String(route.params.personId ?? '') || lastCenters.get(props.treeId)
  return [
    { label: 'Accueil', icon: 'i-lucide-house', name: 'tree', isActive: route.name === 'tree' },
    { label: 'Famille', icon: 'i-lucide-network', name: 'family', isActive: route.name === 'family', params: personId ? { personId } : {} },
    { label: 'Ascendance', icon: 'i-lucide-git-fork', name: 'ascent', isActive: route.name === 'ascent' },
    { label: 'Personnes', icon: 'i-lucide-users-round', name: 'people', isActive: route.name === 'people' || route.name === 'person' },
    { label: 'Lacunes', icon: 'i-lucide-clipboard-list', name: 'missing', isActive: route.name === 'missing' },
  ]
})
</script>

<template>
  <UContainer class="flex items-center justify-between gap-1 max-sm:px-2">
    <nav aria-label="Écrans de l’arbre" class="flex min-w-0 max-sm:flex-1 sm:gap-1">
      <RouterLink
        v-for="tab in tabs"
        :key="tab.name"
        :to="{ name: tab.name, params: { treeId, ...tab.params } }"
        class="-mb-px flex items-center gap-x-2 border-b-2 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary max-sm:flex-1 max-sm:flex-col max-sm:gap-y-0.5 max-sm:py-1.5 max-sm:text-xs sm:px-3"
        :class="tab.isActive ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-default'"
        :aria-current="tab.isActive ? 'page' : undefined"
      >
        <UIcon :name="tab.icon" class="size-4 max-sm:size-5" /> {{ tab.label }}
      </RouterLink>
    </nav>
    <FilterButton :tree-id="treeId" />
  </UContainer>
</template>
