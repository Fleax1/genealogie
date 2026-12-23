<script lang="ts">
import type { Proposal } from '../../../../core/proposals/proposals.ts'

/** Ce qui appuie une proposition. Sans acte, c'est une hypothèse. */
export type Proof = Omit<Proposal, 'content'>
export const blankProof = (): Proof => ({ source: null, page: '', quality: '0', reason: '' })
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { REASON_MAX } from '../../../../core/proposals/proposals.ts'
import { useActs } from '../../data/acts.ts'
import ActPicker from './ActPicker.vue'
import QualitySelect from './QualitySelect.vue'

/** D'où un proche tient ce qu'il propose. Rien n'est obligatoire. */
const props = defineProps<{ treeId: number; /** La proposition est elle-même une source : elle n'en cite pas. */ isSource?: boolean }>()
const proof = defineModel<Proof>({ required: true })
const { list } = useActs(() => props.treeId, () => proof.value.source !== null)

const isPicking = ref(false)
watch(proof, () => (isPicking.value = false))
const title = computed(() => {
  const { source } = proof.value
  return (source && 'id' in source && list.value?.acts.find(({ id }) => id === source.id)?.title) || 'Acte de l’arbre'
})
function cite(id: number) {
  Object.assign(proof.value, { source: { id }, quality: '3' })
  isPicking.value = false
}
const forget = () => Object.assign(proof.value, { source: null, page: '', quality: '0' })
</script>

<template>
  <div class="space-y-4 border-t border-default pt-5">
    <UFormField label="Comment le sais-tu ?" hint="Facultatif" help="La personne qui valide lira ta réponse.">
      <UTextarea v-model="proof.reason" size="lg" class="w-full" :rows="2" autoresize :maxrows="10" :maxlength="REASON_MAX" placeholder="Un souvenir de famille, une photo, un livret de famille…" />
    </UFormField>
    <template v-if="!isSource">
      <div v-if="proof.source" class="space-y-3 rounded-lg bg-default p-4 ring ring-default">
        <div class="flex items-start justify-between gap-2">
          <p class="min-w-0 font-medium break-words text-highlighted">{{ title }}</p>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-x" aria-label="Ne plus citer cet acte" title="Ne plus citer" @click="forget" />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <QualitySelect v-model="proof.quality" />
          <UFormField label="Page ou vue" hint="Facultatif"><UInput v-model="proof.page" size="lg" class="w-full" autocomplete="off" /></UFormField>
        </div>
      </div>
      <ActPicker v-else-if="isPicking" :tree-id="treeId" @pick="cite($event.id)" />
      <UButton v-else color="neutral" variant="ghost" class="-ml-2.5" icon="i-lucide-book-open-text" @click="isPicking = true">Citer un acte de l’arbre</UButton>
    </template>
  </div>
</template>
