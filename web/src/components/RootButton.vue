<script setup lang="ts">
/** Retour à l'individu racine, toujours visible au-dessus d'un arbre. Ne change pas la racine. */
defineProps<{ name: string }>()
defineEmits<{ show: [] }>()
</script>

<template>
  <div class="tree-float p-1">
    <UButton color="primary" variant="ghost" size="lg" icon="i-lucide-house" class="whitespace-nowrap" :aria-label="`Revenir au Sosa 1, ${name}`" :title="`Revenir à ${name}`" @click="$emit('show')">Sosa 1</UButton>
  </div>
</template>
