<script setup lang="ts">
/** Ce que vaut l'acte pour cette information. */
const quality = defineModel<string>({ required: true })
const NONE = 'none'
const items = [
  { value: '3', label: 'Prouvé', description: 'L’acte le dit clairement' },
  { value: '2', label: 'Déduction', description: 'Il permet de le conclure' },
  { value: '1', label: 'Douteux', description: 'Il se contredit ou se lit mal' },
  { value: '0', label: 'Hypothèse', description: 'Une piste à vérifier' },
  { value: NONE, label: 'Non précisé' },
]
</script>

<template>
  <UFormField label="Niveau de confiance">
    <USelect :model-value="quality || NONE" :items="items" size="lg" class="w-full" @update:model-value="quality = $event === NONE ? '' : String($event)" />
  </UFormField>
</template>
