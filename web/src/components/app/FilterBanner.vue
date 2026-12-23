<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Side } from '../../../../core/tree/ancestors.ts'
import { useAncestorFilter } from '../../data/ancestor-filter.ts'
import { useTreeData } from '../../data/tree-data.ts'
import { formatNumber, plural } from '../../data/trees.ts'

/** Rappel du filtre actif, avec son effectif et ses réglages. */
const props = defineProps<{ treeId: number }>()
const { settings, isOn, kept, generations, update } = useAncestorFilter(() => props.treeId)
const { tree } = useTreeData(() => props.treeId)

/** Les réglages arrivent juste après le reste : la réponse au bouton est immédiate. */
const hasControls = ref(false)
watch(isOn, () => {
  hasControls.value = false
  requestAnimationFrame(() => setTimeout(() => (hasControls.value = isOn.value)))
}, { immediate: true })

const sides = [{ value: 'both', label: 'Les deux côtés' }, { value: 'paternal', label: 'Côté paternel' }, { value: 'maternal', label: 'Côté maternel' }]
const range = computed(() => {
  // Un réglage plus grand que l'arbre reste choisi, même après un changement de racine.
  const highest = Math.max(generations.value, settings.value.from ?? 1, settings.value.to ?? 1)
  return Array.from({ length: highest }, (_, index) => ({ value: index + 1, label: String(index + 1) }))
})
const from = computed(() => settings.value.from ?? 1)
const lasts = computed(() => [...range.value.filter(({ value }) => value >= from.value), { value: 0, label: 'la dernière' }])
const setFrom = (value: number) => {
  const { to } = settings.value
  update({ from: value === 1 ? undefined : value, ...(to !== undefined && to < value && { to: value }) })
}
</script>

<template>
  <div v-if="isOn" class="border-t border-primary/20 bg-primary/8" role="region" aria-label="Filtre actif">
    <UContainer class="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-1.5 text-sm">
      <p class="text-default" role="status">
        <strong class="font-semibold text-primary">Ancêtres directs</strong>
        <template v-if="kept && tree"> : {{ plural(kept.size, 'personne') }} sur {{ formatNumber(tree.people.length) }}</template>
      </p>
      <div class="flex min-h-7 flex-wrap items-center gap-1.5 text-muted max-sm:w-full sm:ml-auto">
        <template v-if="hasControls">
          <USelect :model-value="settings.side ?? 'both'" :items="sides" size="sm" class="w-38" aria-label="Côté" @update:model-value="update({ side: $event === 'both' ? undefined : ($event as Side) })" />
          <span class="max-sm:sr-only">générations</span>
          <USelect :model-value="from" :items="range" size="sm" class="w-14" aria-label="Première génération" @update:model-value="setFrom(Number($event))" />
          <span>à</span>
          <USelect :model-value="settings.to ?? 0" :items="lasts" size="sm" class="w-31" aria-label="Dernière génération" @update:model-value="update({ to: Number($event) || undefined })" />
          <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Couper le filtre" @click="update({ isOn: false })" />
        </template>
      </div>
    </UContainer>
  </div>
</template>
