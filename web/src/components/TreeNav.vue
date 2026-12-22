<script lang="ts">
/** Dernière personne au centre de la vue famille et de la descendance, par arbre : l'onglet y revient. */
const lastCenters = { family: new Map<number, string>(), descent: new Map<number, string>() }
/** Dernier dessin choisi pour l'ascendance, par arbre : arbre ou roue. */
const lastAscents = new Map<number, 'ascent' | 'wheel'>()
</script>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { hasChildren } from '../../../core/compact.ts'
import { useTreeData } from '../tree-data.ts'
import FilterButton from './FilterButton.vue'

/** Écrans d'un arbre, toujours au même endroit. */
const props = defineProps<{ treeId: number }>()
const route = useRoute()
const { tree } = useTreeData(() => props.treeId)

watch(() => route.fullPath, () => {
  const { name, params } = route
  if ((name === 'family' || name === 'descent') && params.personId) lastCenters[name].set(props.treeId, String(params.personId))
  if (name === 'ascent' || name === 'wheel') lastAscents.set(props.treeId, name)
}, { immediate: true })

const tabs = computed(() => {
  // Depuis une fiche, la vue famille s'ouvre sur cette personne. La descendance aussi, si elle a des enfants.
  const own = String(route.params.personId ?? '')
  const personId = own || lastCenters.family.get(props.treeId)
  const isParent = own && tree.value && hasChildren(tree.value, Number(own))
  const forebearId = isParent ? own : lastCenters.descent.get(props.treeId)
  return [
    { label: 'Accueil', icon: 'i-lucide-house', name: 'tree', isActive: route.name === 'tree' },
    { label: 'Famille', icon: 'i-lucide-network', name: 'family', isActive: route.name === 'family', params: personId ? { personId } : {} },
    { label: 'Ascendance', icon: 'i-lucide-git-fork', name: lastAscents.get(props.treeId) ?? 'ascent', isActive: route.name === 'ascent' || route.name === 'wheel' },
    { label: 'Descendance', icon: 'i-lucide-list-tree', name: 'descent', isActive: route.name === 'descent', params: forebearId ? { personId: forebearId } : {} },
    { label: 'Personnes', icon: 'i-lucide-users-round', name: 'people', isActive: route.name === 'people' || route.name === 'person' },
    { label: 'Carte', icon: 'i-lucide-map', name: 'map', isActive: route.name === 'map' },
    { label: 'Lacunes', icon: 'i-lucide-clipboard-list', name: 'missing', isActive: route.name === 'missing' },
    { label: 'Statistiques', short: 'Stats', icon: 'i-lucide-chart-column', name: 'statistics', isActive: route.name === 'statistics' },
  ]
})
</script>

<template>
  <UContainer class="flex items-center justify-between gap-1 max-sm:px-2">
    <nav aria-label="Écrans de l’arbre" class="flex min-w-0 max-lg:flex-1">
      <RouterLink
        v-for="tab in tabs"
        :key="tab.label"
        :to="{ name: tab.name, params: { treeId, ...tab.params } }"
        class="-mb-px flex items-center gap-x-1.5 border-b-2 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary max-lg:flex-auto max-lg:flex-col max-lg:gap-y-0.5 max-lg:py-1.5 max-lg:text-xs max-sm:text-[0.625rem] max-[25rem]:text-[0.5625rem] max-[25rem]:tracking-tight max-[22rem]:text-[0.5rem] lg:px-1.5 xl:px-2.5"
        :class="tab.isActive ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-default'"
        :aria-current="tab.isActive ? 'page' : undefined"
      >
        <UIcon :name="tab.icon" class="size-4 max-lg:size-5" />
        <template v-if="tab.short"><span class="max-xl:sr-only">{{ tab.label }}</span><span class="xl:hidden" aria-hidden="true">{{ tab.short }}</span></template>
        <template v-else>{{ tab.label }}</template>
      </RouterLink>
    </nav>
    <FilterButton :tree-id="treeId" />
  </UContainer>
</template>
