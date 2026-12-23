<script setup lang="ts">
import { ref } from 'vue'
import { isPhone } from '../../ui/screen.ts'
import TreeSettingsList from '../tree/TreeSettingsList.vue'

/**
 * Les deux boutons d'un arbre dessiné : « Affichage », qui réunit tous les réglages, et le retour à la racine.
 * Sur téléphone, le panneau s'ouvre en bas et contient aussi le zoom, que l'ordinateur garde à l'écran.
 */
const props = defineProps<{
  hasBranches?: boolean
  /** Propositions en attente. Sans elles, leur réglage est absent. */
  count: number
  root?: { name: string; given: string } | undefined
  canvas: { zoomBy(factor: number): void; fit(): void; center(): void }
}>()
defineEmits<{ root: [] }>()
/** `close` : avant d'ouvrir une autre fenêtre, pour ne pas la retrouver dessous ensuite. */
defineSlots<{ default?(scope: { close: () => void }): unknown }>()
const isOpen = ref(false)
const close = () => (isOpen.value = false)
function fit() {
  close()
  props.canvas.fit()
}
const PILL = 'tree-pill h-12 gap-2 px-4.5 text-[0.9375rem] font-semibold text-highlighted'
</script>

<template>
  <UDrawer v-if="isPhone" v-model:open="isOpen" title="Affichage" description="Réglages du dessin" :ui="{ header: 'sr-only', container: 'pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]' }">
    <UButton color="neutral" variant="ghost" icon="i-lucide-sliders-horizontal" :class="PILL" :ui="{ leadingIcon: 'text-primary' }">Affichage</UButton>
    <template #body>
      <p class="mb-4 text-lg font-semibold text-highlighted" aria-hidden="true">Affichage</p>
      <TreeSettingsList :has-branches="hasBranches" :count="count"><slot :close="close" /></TreeSettingsList>
      <div class="mt-5 flex gap-2">
        <UButton class="h-11 flex-1 justify-center" color="neutral" variant="subtle" icon="i-lucide-maximize" @click="fit">Tout voir</UButton>
        <UButton class="size-11 justify-center" color="neutral" variant="subtle" icon="i-lucide-minus" aria-label="Dézoomer" @click="canvas.zoomBy(1 / 1.3)" />
        <UButton class="size-11 justify-center" color="neutral" variant="subtle" icon="i-lucide-plus" aria-label="Zoomer" @click="canvas.zoomBy(1.3)" />
      </div>
    </template>
  </UDrawer>
  <UPopover v-else v-model:open="isOpen" :content="{ align: 'start', side: 'top' }">
    <UButton color="neutral" variant="ghost" icon="i-lucide-sliders-horizontal" :class="PILL" :ui="{ leadingIcon: 'text-primary' }">Affichage</UButton>
    <template #content>
      <div class="max-h-[70dvh] w-92 overflow-y-auto p-4"><TreeSettingsList :has-branches="hasBranches" :count="count"><slot :close="close" /></TreeSettingsList></div>
    </template>
  </UPopover>
  <UButton v-if="root" color="neutral" variant="ghost" icon="i-lucide-house" class="min-w-0" :class="PILL" :ui="{ leadingIcon: 'text-primary' }" :aria-label="`Revenir à ${root.name}, Sosa 1`" @click="$emit('root')">
    <span class="truncate">Revenir à {{ root.given }}</span>
  </UButton>
</template>
