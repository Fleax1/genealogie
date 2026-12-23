<script setup lang="ts">
import { useTrees } from '../../data/trees.ts'

const { isLoaded, loadError } = useTrees()
</script>

<template>
  <UContainer as="main" class="flex-1 py-16 text-center">
    <template v-if="isLoaded || loadError">
      <h1 class="text-2xl font-semibold text-highlighted">{{ loadError || 'Cet arbre n’existe pas' }}</h1>
      <UButton class="mt-6" color="neutral" variant="subtle" :to="{ name: 'home' }">Voir tous les arbres</UButton>
    </template>
  </UContainer>
</template>
