<script setup lang="ts">
import { PEDIGREE_CHOICES, type PedigreeChoice } from '../../../../core/edit/relatives.ts'

defineProps<{ label?: string; disabled?: boolean }>()
/** Absent : le fichier donne une filiation que l'appli ne propose pas. */
const pedigree = defineModel<PedigreeChoice | undefined>({ required: true })

const LABELS: Record<PedigreeChoice, string> = { birth: 'De naissance', recognized: 'Enfant reconnu', adopted: 'Adoption', uncertain: 'Incertaine' }
const items = PEDIGREE_CHOICES.map((value) => ({ value, label: LABELS[value] }))
</script>

<template>
  <USelect v-model="pedigree" :items="items" class="w-48" :aria-label="label" :disabled="disabled" placeholder="Autre" />
</template>
