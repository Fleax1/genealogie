<script setup lang="ts">
import { canEdit } from '../../../../core/sharing/sharing.ts'
import type { TreeSummary } from '../../../../core/tree/trees.ts'

/** Réglages de l'ascendance, en arbre ou en roue, dans « Affichage ». */
defineProps<{ shown: number; choices: { value: number; label: string }[]; isWheel: boolean; summary: TreeSummary }>()
const generations = defineModel<number>('generations', { required: true })
const sosa = defineModel<boolean>('sosa', { required: true })
defineEmits<{ root: [] }>()
</script>

<template>
  <div class="flex items-center justify-between gap-4 text-sm">
    <span aria-hidden="true">Générations</span>
    <USelect :model-value="shown" :items="choices" size="lg" class="w-44" aria-label="Générations affichées" @update:model-value="generations = Number($event)" />
  </div>
  <USwitch v-if="!isWheel" v-model="sosa" class="flex-row-reverse justify-between" :ui="{ wrapper: 'ms-0' }" label="Numéros Sosa" />
  <div v-if="canEdit(summary.access) || summary.access.canDownload" class="flex gap-2">
    <UButton v-if="canEdit(summary.access)" class="h-11 flex-1 justify-center whitespace-nowrap" color="neutral" variant="subtle" icon="i-lucide-flag" @click="$emit('root')">Changer de racine</UButton>
    <UButton v-if="summary.access.canDownload && summary.root" class="h-11 flex-1 justify-center whitespace-nowrap" color="neutral" variant="subtle" icon="i-lucide-printer" :to="{ name: 'print', params: { treeId: summary.id }, query: { document: isWheel ? 'roue' : 'arbre-ascendance', personne: summary.root.id } }">Imprimer</UButton>
  </div>
</template>
