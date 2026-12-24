<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { adoptionChoices } from '../../../../core/edit/adoption.ts'
import { displayName } from '../../../../core/text/names.ts'
import { contributedEvent } from '../../../../core/proposals/contribution.ts'
import type { ProposalContent } from '../../../../core/proposals/proposals.ts'
import { useEditing, type ContributionTarget } from '../../data/editing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { messageOf } from '../../data/trees.ts'
import EventChoice from '../editor/EventChoice.vue'
import ProofFields, { blankProof, type Proof } from '../acts/ProofFields.vue'
import ProposalFields from './ProposalFields.vue'

/** Fenêtre où un proche écrit ou reprend une proposition. Rien n'est écrit dans l'arbre. */
const props = defineProps<{ tree: LoadedTree }>()
const target = defineModel<ContributionTarget | undefined>('target', { required: true })
const emit = defineEmits<{ done: []; closed: [] }>()
const { propose } = useEditing(() => props.tree.treeId)

/** Copie de la cible : le contenu reste affiché pendant que la fenêtre se ferme. */
const shown = ref<ContributionTarget>()
const content = ref<ProposalContent>()
const proof = ref<Proof>(blankProof())
/** Sorte d'événement choisie, avec la fiche qui le reçoit. */
const choice = ref('')
const error = ref('')
const isSaving = ref(false)
let initial = ''
const state = () => JSON.stringify([content.value, proof.value])
const isDirty = computed(() => state() !== initial)
const copy = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T

watch(target, (next) => {
  if (!next) return
  shown.value = next
  choice.value = error.value = ''
  proof.value = blankProof()
  content.value = next.kind === 'new' ? copy(next.content) : undefined
  if (next.kind === 'again') ({ content: content.value, ...proof.value } = copy(next.view.proposal))
  initial = state()
})
const partnersOf = (familyId: number) => {
  const one = shown.value
  if (one?.kind !== 'new-event') return []
  return (props.tree.unions.get(one.personId) ?? []).find(({ id }) => id === familyId)?.partners.filter((id) => id !== one.personId) ?? []
}
/** Sans la fiche sous les yeux, qui adopte ne se choisit pas : ce qui est proposé reste. */
const adoptions = computed(() => {
  const one = shown.value
  const record = one?.kind === 'new-event' ? one.records[0] : one?.kind === 'new' ? one.record : undefined
  const known = content.value?.kind === 'event' ? content.value.target?.adoption : undefined
  return record && adoptionChoices(record.origins ?? [], known, (id) => displayName(props.tree.personOf.get(id)))
})
/** Changer de sorte garde ce qui est déjà saisi. */
watch(choice, (value) => {
  const one = shown.value
  const [recordId, tag] = value.split('.')
  if (one?.kind !== 'new-event' || !tag) return
  const known = content.value?.kind === 'event' ? content.value.event : { type: '', value: '', date: '', place: '', cause: '', notes: [] }
  content.value = contributedEvent(props.tree, one.personId, Number(recordId), null, { ...known, tag })
})
const title = computed(() => (shown.value?.kind === 'new' ? shown.value.title : shown.value?.kind === 'again' ? 'Modifier ta proposition' : 'Proposer un événement'))
const description = computed(() => (shown.value?.kind === 'again' ? shown.value.view.title : 'Rien ne change dans l’arbre tant que ta proposition n’est pas validée.'))

async function send() {
  if (isSaving.value || !content.value) return
  isSaving.value = true
  error.value = ''
  try {
    await propose({ content: content.value, ...proof.value }, shown.value?.kind === 'again' ? shown.value.view.id : undefined)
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
  <!-- Un clic à côté ne fait pas perdre une saisie commencée. -->
  <UModal :open="target !== undefined" :title="title" :description="description" :dismissible="!isDirty" @update:open="!$event && (target = undefined)" @after:leave="emit('closed')">
    <template #body>
      <form id="contribution-form" class="space-y-5" @submit.prevent="send">
        <EventChoice v-if="shown?.kind === 'new-event'" v-model="choice" :tree="tree" :records="shown.records" :partners-of="partnersOf" />
        <template v-if="content">
          <ProposalFields v-model="content" :places="tree.places" :adoptions="adoptions" />
          <ProofFields v-model="proof" :tree-id="tree.treeId" :is-source="content.kind === 'act'" />
        </template>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
        <UButton v-if="content" type="submit" form="contribution-form" icon="i-lucide-send" :loading="isSaving">{{ shown?.kind === 'again' ? 'Enregistrer' : 'Proposer' }}</UButton>
      </div>
    </template>
  </UModal>
</template>
