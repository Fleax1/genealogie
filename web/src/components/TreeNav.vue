<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

/** Écrans d'un arbre, toujours au même endroit. */
defineProps<{ treeId: number }>()
const route = useRoute()
const tabs = computed(() => [
  { label: 'Accueil de l’arbre', icon: 'i-lucide-house', name: 'tree', isActive: route.name === 'tree' },
  { label: 'Personnes', icon: 'i-lucide-users-round', name: 'people', isActive: route.name === 'people' || route.name === 'person' },
])
</script>

<template>
  <UContainer as="nav" aria-label="Écrans de l’arbre" class="flex gap-1">
    <RouterLink
      v-for="tab in tabs"
      :key="tab.name"
      :to="{ name: tab.name, params: { treeId } }"
      class="-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
      :class="tab.isActive ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-default'"
      :aria-current="tab.isActive ? 'page' : undefined"
    >
      <UIcon :name="tab.icon" class="size-4" /> {{ tab.label }}
    </RouterLink>
  </UContainer>
</template>
