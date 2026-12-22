<script setup lang="ts">
import { defineShortcuts, useToast } from '@nuxt/ui/composables'
import { useRouter } from 'vue-router'
import { useAncestorFilter } from '../ancestor-filter.ts'

/** Bouton « Ancêtres directs », au même endroit sur tous les écrans d'un arbre. Touche A. */
const props = defineProps<{ treeId: number }>()
const { isOn, hasRoot, update } = useAncestorFilter(() => props.treeId)
const router = useRouter()
const toast = useToast()

function toggle() {
  if (hasRoot.value) return update({ isOn: !isOn.value })
  toast.add({ title: 'Choisis d’abord l’individu racine', description: 'Le filtre garde cette personne et ses ancêtres.', icon: 'i-lucide-flag' })
  void router.push({ name: 'tree', params: { treeId: props.treeId } })
}
defineShortcuts({ a: toggle })
</script>

<template>
  <UButton
    :color="isOn ? 'primary' : 'neutral'"
    :variant="isOn ? 'solid' : 'outline'"
    icon="i-lucide-list-filter"
    class="my-1 shrink-0"
    aria-label="Ancêtres directs"
    title="Ancêtres directs (touche A)"
    :aria-pressed="isOn"
    @click="toggle"
  >
    <span class="max-md:hidden">Ancêtres directs</span>
    <UKbd value="A" class="max-lg:hidden" aria-hidden="true" />
  </UButton>
</template>
