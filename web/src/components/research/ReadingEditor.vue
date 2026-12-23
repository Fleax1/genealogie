<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, useId, watch } from 'vue'
import { useRouter } from 'vue-router'
import { MAX_PEOPLE, NOTE_MAX, READING_KIND_LABELS, READING_KINDS, READING_RESULT_LABELS, readingProblem, type ReadingInput, type ReadingResult } from '../../../../core/research/journal.ts'
import { searchKey } from '../../../../core/text/text.ts'
import { useActs } from '../../data/acts.ts'
import { useJournal, type ReadingTarget } from '../../data/journal.ts'
import { entryOf } from '../../data/research.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { messageOf } from '../../data/trees.ts'
import PeopleField from '../editor/PeopleField.vue'
import PlaceField from '../editor/PlaceField.vue'
import YearsField from './YearsField.vue'

/** Fenêtre où se note un registre lu, avec ou sans résultat. */
const props = defineProps<{ tree: LoadedTree }>()
const target = defineModel<ReadingTarget | undefined>('target', { required: true })
const { journal, save } = useJournal(() => props.tree.treeId)
const { list } = useActs(() => props.tree.treeId, () => target.value !== undefined)
const toast = useToast()
const router = useRouter()

/** Copie de la cible : elle reste affichée pendant que la fenêtre se ferme. */
const reading = ref<ReadingInput>()
const editedId = ref<number>()
const error = ref('')
const isSaving = ref(false)
let initial = ''
const isDirty = computed(() => JSON.stringify(reading.value) !== initial)
watch(target, (next) => {
  if (!next) return
  reading.value = JSON.parse(JSON.stringify(next.reading)) as ReadingInput
  editedId.value = next.id
  initial = JSON.stringify(reading.value)
  error.value = ''
})

const kinds = READING_KINDS.map((value) => ({ value, label: READING_KIND_LABELS[value] }))
const RESULT_HELP: Record<ReadingResult, string> = {
  nothing: 'Tout est lu. L’appli n’y renverra plus.',
  found: 'Saisis ensuite l’acte, pour qu’il entre dans l’arbre.',
  partial: 'Note les vues déjà lues, pour reprendre au bon endroit.',
  unavailable: 'Registre perdu, détruit ou impossible à lire.',
}
const results = (['nothing', 'found', 'partial', 'unavailable'] as const).map((value) => ({ value, label: READING_RESULT_LABELS[value], description: RESULT_HELP[value] }))

const listId = useId()
const repositories = computed(() => {
  const own = reading.value?.repository ?? ''
  const known = new Set([...(list.value?.repositories ?? []), ...(journal.value?.readings ?? []).map(({ repository }) => repository)])
  return [...known].filter((one) => one !== '' && one !== own && searchKey(one).includes(searchKey(own))).slice(0, 8)
})

const TAGS = { birth: 'BIRT', marriage: 'MARR', death: 'DEAT' } as const
async function send() {
  if (isSaving.value || !reading.value) return
  const sent = reading.value
  error.value = readingProblem(sent) ?? ''
  if (error.value) return
  isSaving.value = true
  try {
    await save(sent, editedId.value)
    target.value = undefined
    const [kind, ...otherKinds] = sent.kinds
    const [personId, partnerId] = sent.personIds
    const canEnter = sent.result === 'found' && personId !== undefined && kind !== undefined && kind !== 'other' && otherKinds.length === 0
    toast.add({
      title: editedId.value === undefined ? 'Registre noté dans le journal' : 'Lecture modifiée', color: 'success', icon: 'i-lucide-check',
      ...(canEnter && { duration: 10_000, actions: [{ label: 'Saisir l’acte', color: 'neutral' as const, variant: 'outline' as const, onClick: () => void router.push(entryOf(props.tree.treeId, personId, { tag: TAGS[kind], ...(kind === 'marriage' && partnerId !== undefined && { partnerId }) })) }] }),
    })
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <!-- Un clic à côté ne fait pas perdre une saisie commencée. -->
  <UModal :open="target !== undefined" :title="editedId === undefined ? 'Noter un registre lu' : 'Modifier cette lecture'" description="Ton journal est privé : tes invités ne le voient pas." :dismissible="!isDirty" @update:open="!$event && (target = undefined)">
    <template #body>
      <form v-if="reading" id="reading-form" class="space-y-6" @submit.prevent="send">
        <UCheckboxGroup v-model="reading.kinds" :items="kinds" legend="Ce que contient le registre" :ui="{ fieldset: 'grid grid-cols-2 gap-x-4 gap-y-2' }" />
        <PlaceField v-model="reading.place" label="Commune" :places="tree.places" />
        <YearsField v-model:from="reading.from" v-model:to="reading.to" label="Années lues" help="Sans elles, l’appli ne peut pas savoir ce qui reste à lire." />
        <URadioGroup v-model="reading.result" :items="results" legend="Résultat" />
        <PeopleField v-model="reading.personIds" :tree="tree" label="Personnes cherchées" help="Laisse vide si tu as cherché toute la famille." :max="MAX_PEOPLE" />
        <div class="grid gap-4 sm:grid-cols-6">
          <UFormField label="Vues lues" class="sm:col-span-3"><UInput v-model="reading.views" size="lg" class="w-full" autocomplete="off" placeholder="1 à 45" /></UFormField>
          <UFormField label="Lu le" class="sm:col-span-3"><UInput v-model="reading.readOn" type="date" size="lg" class="w-full" required /></UFormField>
          <UFormField label="Dépôt" class="sm:col-span-4">
            <UInput v-model="reading.repository" size="lg" class="w-full" autocomplete="off" :list="listId" placeholder="Archives départementales, mairie…" />
            <datalist :id="listId"><option v-for="one in repositories" :key="one" :value="one" /></datalist>
          </UFormField>
          <UFormField label="Cote" class="sm:col-span-2"><UInput v-model="reading.callNumber" size="lg" class="w-full" autocomplete="off" /></UFormField>
          <UFormField label="Registre" class="sm:col-span-6"><UInput v-model="reading.register" size="lg" class="w-full" autocomplete="off" placeholder="Mariages 1801-1805" /></UFormField>
          <UFormField label="Lien" class="sm:col-span-6"><UInput v-model="reading.link" size="lg" class="w-full" autocomplete="off" inputmode="url" placeholder="https://" /></UFormField>
          <UFormField label="Note" class="sm:col-span-6"><UTextarea v-model="reading.note" size="lg" class="w-full" :rows="3" autoresize :maxrows="12" :maxlength="NOTE_MAX" /></UFormField>
        </div>
      </form>
    </template>
    <template #footer>
      <div class="w-full space-y-3">
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
        <div class="flex justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
          <UButton type="submit" form="reading-form" :loading="isSaving">Enregistrer</UButton>
        </div>
      </div>
    </template>
  </UModal>
</template>
