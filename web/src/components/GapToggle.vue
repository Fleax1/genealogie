<script setup lang="ts">
import { isSpotlit } from '../missing.ts'
</script>

<template>
  <div class="tree-float p-1">
    <UButton
      :color="isSpotlit ? 'warning' : 'neutral'" :variant="isSpotlit ? 'subtle' : 'ghost'" size="lg" icon="i-lucide-clipboard-list"
      aria-label="Mettre les lacunes en évidence" title="Mettre les lacunes en évidence" :aria-pressed="isSpotlit" @click="isSpotlit = !isSpotlit"
    >
      <span class="max-xl:hidden">Lacunes</span>
    </UButton>
  </div>
</template>
