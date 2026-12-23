<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Proposal, ProposalView } from '../../../core/proposals.ts'
import { SEXES } from '../../../core/edit.ts'
import { sexLabel } from '../../../core/labels.ts'
import { useEditing } from '../editing.ts'
import type { LoadedTree } from '../tree-data.ts'
import { messageOf } from '../trees.ts'
import ActFieldset from './ActFieldset.vue'
import DateField from './DateField.vue'
import EventFields from './EventFields.vue'
import NewPersonFields from './NewPersonFields.vue'
import PedigreeSelect from './PedigreeSelect.vue'
import PlaceField from './PlaceField.vue'
import QualitySelect from './QualitySelect.vue'

/** Corrige une proposition de Claude, puis la valide. Qui elle concerne et sa source ne se changent pas : on la refuse alors. */
const props = defineProps<{ tree: LoadedTree }>()
const target = defineModel<ProposalView | undefined>('target', { required: true })
const emit = defineEmits<{ done: []; closed: [] }>()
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
const content = computed(() => draft.value?.content)
const relation = computed(() => (content.value?.kind === 'person' || content.value?.kind === 'link' ? content.value.relation : null))

const NONE = 'none'
const sexItems = [{ value: NONE, label: sexLabel('') }, ...SEXES.map((value) => ({ value, label: sexLabel(value) }))]

async function send() {
  if (isSaving.value || !shown.value || !draft.value) return
  error.value = ''
  isSaving.value = true
  try {
    await accept([...shown.value.needs, shown.value], draft.value)
    target.value = undefined
    emit('done')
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
      <form v-if="draft && content" id="proposal-form" class="space-y-5" @submit.prevent="send">
        <NewPersonFields v-if="content.kind === 'person'" v-model="content.person" :places="tree.places" />
        <EventFields v-else-if="content.kind === 'event'" v-model="content.event" :places="tree.places" />
        <ActFieldset v-else-if="content.kind === 'act'" v-model="content.fields" :repositories="[]" />
        <UFormField v-else-if="content.kind === 'note'" label="Note"><UTextarea v-model="content.text" size="lg" class="w-full" :rows="5" autoresize :maxrows="16" /></UFormField>
        <template v-else-if="content.kind === 'identity'">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Prénoms"><UInput v-model="content.given" size="lg" class="w-full" autocomplete="off" /></UFormField>
            <UFormField label="Nom de famille"><UInput v-model="content.surname" size="lg" class="w-full" autocomplete="off" /></UFormField>
          </div>
          <UFormField label="Surnom ou prénom d’usage"><UInput v-model="content.nickname" class="w-full" autocomplete="off" /></UFormField>
          <UFormField label="Sexe"><USelect :model-value="content.sex || NONE" :items="sexItems" class="w-48" @update:model-value="content.sex = $event === NONE ? '' : String($event)" /></UFormField>
        </template>

        <div v-if="relation?.kind === 'partner'" class="grid gap-4 sm:grid-cols-2" :class="content.kind === 'person' && 'border-t border-default pt-5'">
          <DateField v-model="relation.marriage.date" label="Date du mariage" is-brief />
          <PlaceField v-model="relation.marriage.place" label="Lieu du mariage" :places="tree.places" is-brief />
        </div>
        <UFormField v-else-if="relation" label="Filiation"><PedigreeSelect :model-value="relation.pedigree" @update:model-value="$event && (relation.pedigree = $event)" /></UFormField>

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
