<script setup lang="ts">
/** Deux dessins de la même ascendance : en arbre ou en roue. */
defineProps<{ treeId: number; isWheel: boolean }>()
</script>

<template>
  <nav class="tree-float flex items-center gap-0.5 p-1" aria-label="Dessin de l’ascendance">
    <UButton
      v-for="{ name, label, icon, isActive } in [
        { name: 'ascent', label: 'Arbre', icon: 'i-lucide-git-fork', isActive: !isWheel },
        { name: 'wheel', label: 'Roue', icon: 'i-lucide-chart-pie', isActive: isWheel },
      ]"
      :key="name" size="lg" :color="isActive ? 'primary' : 'neutral'" :variant="isActive ? 'subtle' : 'ghost'" :icon="icon" :to="{ name, params: { treeId } }"
      replace :aria-current="isActive ? 'page' : undefined"
    >
      {{ label }}
    </UButton>
  </nav>
</template>
