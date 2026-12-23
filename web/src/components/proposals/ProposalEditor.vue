<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Proposal, ProposalView } from '../../../../core/proposals/proposals.ts'
import { useEditing } from '../../data/editing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { messageOf } from '../../data/trees.ts'
import ProposalFields from './ProposalFields.vue'
import QualitySelect from '../acts/QualitySelect.vue'

/** Corrige une proposition, puis la valide. Qui elle concerne et sa source ne se changent pas : on la refuse alors. */
const props = defineProps<{ tree: LoadedTree }>()
const target = defineModel<ProposalView | undefined>('target', { required: true })
const emit = defineEmits<{ done: [decided: number[]]; closed: [] }>()
const { accept } = useEditing(() => props.tree.treeId)

/** Copie : le contenu reste affiché pendant que la fenêtre se ferme. */
const shown = ref<ProposalView>()
const draft = ref<Proposal>()
const error = ref('')
const isSaving = ref(false)
const isDirty = computed(() => draft.value !== undefined && JSON.stringify(draft.value) !== JSON.stringify(shown.value?.proposal))
watch(target, (next) => {
  if (!next) return
  shown.value = next
  draft.value = JSON.parse(JSON.stringify(next.proposal)) as Proposal
  error.value = ''
})

async function send() {
  if (isSaving.value || !shown.value || !draft.value) return
  error.value = ''
  isSaving.value = true
  try {
    const decided = [...shown.value.needs, shown.value]
    await accept(decided, draft.value)
    target.value = undefined
    emit('done', decided.map(({ id }) => id))
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <UModal :open="target !== undefined" title="Corriger la proposition" :description="shown?.title" :dismissible="!isDirty" @update:open="!$event && (target = undefined)" @after:leave="emit('closed')">
    <template #body>
      <form v-if="draft" id="proposal-form" class="space-y-5" @submit.prevent="send">
        <ProposalFields v-model="draft.content" :places="tree.places" />

        <div v-if="draft.source" class="grid gap-4 border-t border-default pt-5 sm:grid-cols-2">
          <UFormField label="Page ou vue de la source"><UInput v-model="draft.page" size="lg" class="w-full" autocomplete="off" /></UFormField>
          <QualitySelect v-model="draft.quality" />
        </div>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
        <UButton type="submit" form="proposal-form" icon="i-lucide-check" :loading="isSaving">Valider</UButton>
      </div>
    </template>
  </UModal>
</template>
