<script setup lang="ts">
/** Deux dessins de la même ascendance : en arbre ou en roue. */
defineProps<{ treeId: number; isWheel: boolean }>()
</script>

<template>
  <nav class="flex items-center gap-1 rounded-2xl bg-accented/70 p-1 backdrop-blur" aria-label="Dessin de l’ascendance">
    <UButton
      v-for="{ name, label, icon, isActive } in [
        { name: 'ascent', label: 'Arbre', icon: 'i-lucide-git-fork', isActive: !isWheel },
        { name: 'wheel', label: 'Roue', icon: 'i-lucide-chart-pie', isActive: isWheel },
      ]"
      :key="name" class="h-10 flex-1 justify-center rounded-xl px-5 font-semibold" :class="isActive ? 'bg-default text-highlighted shadow-sm' : 'text-muted'" color="neutral" variant="ghost" :icon="icon" :to="{ name, params: { treeId } }"
      replace :aria-current="isActive ? 'page' : undefined"
    >
      {{ label }}
    </UButton>
  </nav>
</template>
