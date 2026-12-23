<script setup lang="ts">
import { ref } from 'vue'
import type { RelativeTarget } from '../../../../core/edit/relative-choices.ts'
import RelativeEditor from '../editor/RelativeEditor.vue'

/** Commence un arbre vide par une première personne. */
defineProps<{ treeId: number }>()
const target = ref<RelativeTarget | 'first'>()
</script>

<template>
  <UButton color="neutral" variant="subtle" size="lg" icon="i-lucide-user-round-plus" @click="target = 'first'">Commencer sans fichier</UButton>
  <RelativeEditor v-model:target="target" :tree-id="treeId" />
</template>
