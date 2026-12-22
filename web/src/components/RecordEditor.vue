<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FAMILY_EVENT_CHOICES, PERSON_EVENT_CHOICES, type EditableRecord, type EventInput, type NameInput, type NoteInput, type RecordEdit } from '../../../core/edit.ts'
import { eventLabel } from '../../../core/labels.ts'
import { displayName } from '../../../core/names.ts'
import { useEditing, type EditTarget } from '../editing.ts'
import type { LoadedTree } from '../tree-data.ts'
import { messageOf } from '../trees.ts'
import EventFields from './EventFields.vue'
import NamesFields from './NamesFields.vue'
import NotesFields from './NotesFields.vue'

/** Fenêtre de saisie d'une fiche : noms, notes ou un événement. */
const props = defineProps<{ tree: LoadedTree; partnersOf: (familyId: number) => number[] }>()
const target = defineModel<EditTarget | undefined>('target', { required: true })
const { save } = useEditing(() => props.tree.treeId)

/** Copie de la cible : le contenu reste affiché pendant que la fenêtre se ferme. */
const shown = ref<EditTarget>()
const names = ref<NameInput[]>([])
const sex = ref('')
const notes = ref<NoteInput[]>([])
const event = ref<EventInput>()
/** Sorte d'événement choisie, avec la fiche qui le reçoit : « 12.OCCU ». */
const choice = ref('')
const error = ref('')
const isSaving = ref(false)
const isDeleting = ref(false)
let initial = ''

const copy = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T
const state = () => JSON.stringify([names.value, sex.value, notes.value, event.value, choice.value])
const isDirty = computed(() => state() !== initial)

watch(target, (next) => {
  if (!next) return
  shown.value = next
  error.value = choice.value = sex.value = ''
  isDeleting.value = false
  names.value = []
  notes.value = []
  event.value = undefined
  if (next.kind === 'identity') {
    names.value = copy(next.record.names)
    if (names.value.length === 0) names.value.push({ at: null, given: '', surname: '', nickname: '', type: '' })
    sex.value = next.record.sex
  } else if (next.kind === 'notes') {
    notes.value = copy(next.record.notes)
    if (notes.value.length === 0) notes.value.push({ at: null, text: '' })
  } else if (next.kind === 'event') {
    event.value = next.input && copy(next.input)
  }
  initial = state()
})

const titleOf = (record: EditableRecord, isPerson: boolean) => {
  if (isPerson) return 'Cette personne'
  const partners = props.partnersOf(record.recordId).map((id) => displayName(props.tree.personOf.get(id)))
  return partners.length > 0 ? `Union avec ${partners.join(' et ')}` : 'Union sans conjoint connu'
}
const choices = computed(() => {
  if (shown.value?.kind !== 'new-event') return []
  return shown.value.records.map((record, rank) => [
    { type: 'label' as const, label: titleOf(record, rank === 0) },
    ...(rank === 0 ? PERSON_EVENT_CHOICES : FAMILY_EVENT_CHOICES).map((tag) => ({ value: `${record.recordId}.${tag}`, label: tag === 'EVEN' ? 'Autre événement' : tag === 'FACT' ? 'Autre information' : eventLabel(tag) })),
  ])
})
/** Changer de sorte garde ce qui est déjà saisi. */
watch(choice, (value) => {
  const tag = value.split('.')[1]
  if (tag) event.value = { ...(event.value ?? { type: '', value: '', date: '', place: '', cause: '', notes: [] }), tag }
})

const title = computed(() => {
  const one = shown.value
  if (one?.kind === 'identity') return 'Modifier le nom'
  if (one?.kind === 'notes') return 'Notes'
  if (one?.kind === 'new-event') return 'Ajouter un événement'
  return event.value ? eventLabel(event.value.tag) : 'N’a pas eu lieu'
})

/** Demande à envoyer, avec la fiche concernée. */
function request(): { record: EditableRecord; edit: RecordEdit } | undefined {
  const one = shown.value
  if (one?.kind === 'identity') return { record: one.record, edit: { kind: 'identity', names: names.value, sex: sex.value } }
  if (one?.kind === 'notes') return { record: one.record, edit: { kind: 'notes', notes: notes.value } }
  if (one?.kind === 'event' && event.value) return { record: one.record, edit: { kind: 'event', at: one.at, event: event.value } }
  if (one?.kind !== 'new-event' || !event.value) return undefined
  const record = one.records.find(({ recordId }) => String(recordId) === choice.value.split('.')[0])
  return record && { record, edit: { kind: 'event', at: null, event: event.value } }
}

async function send(what: ReturnType<typeof request>) {
  if (!what || isSaving.value) return
  isSaving.value = true
  error.value = ''
  try {
    await save(what.record, what.edit)
    target.value = undefined
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
const remove = () => {
  const one = shown.value
  if (one?.kind === 'event') void send({ record: one.record, edit: { kind: 'delete-event', at: one.at } })
}
const canDelete = computed(() => shown.value?.kind === 'event')
</script>

<template>
  <!-- Un clic à côté ne fait pas perdre une saisie commencée. -->
  <UModal :open="target !== undefined" :title="title" :dismissible="!isDirty" @update:open="!$event && (target = undefined)">
    <template #body>
      <form id="record-form" class="space-y-5" @submit.prevent="send(request())">
        <NamesFields v-if="shown?.kind === 'identity'" v-model:names="names" v-model:sex="sex" />
        <NotesFields v-else-if="shown?.kind === 'notes'" v-model="notes" />
        <template v-else>
          <UFormField v-if="shown?.kind === 'new-event'" label="Quel événement ?">
            <USelect v-model="choice" :items="choices" size="lg" class="w-full" placeholder="Choisis dans la liste" />
          </UFormField>
          <EventFields v-if="event" v-model="event" :places="tree.places" />
          <p v-else-if="shown?.kind === 'event'" class="text-default">Le fichier indique que cet événement n’a pas eu lieu. Tu peux retirer cette mention.</p>
        </template>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
        <UAlert v-if="isDeleting" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="Supprimer cet événement ?" description="Ses notes, ses témoins et ses liens vers des sources partent avec lui. Tu pourras annuler depuis l’historique." />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-end gap-2">
        <template v-if="isDeleting">
          <UButton color="neutral" variant="ghost" @click="isDeleting = false">Garder</UButton>
          <UButton color="error" :loading="isSaving" @click="remove">Supprimer</UButton>
        </template>
        <template v-else>
          <UButton v-if="canDelete" class="mr-auto" color="error" variant="ghost" icon="i-lucide-trash-2" @click="isDeleting = true">Supprimer</UButton>
          <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
          <UButton v-if="event || shown?.kind === 'identity' || shown?.kind === 'notes'" type="submit" form="record-form" :loading="isSaving">Enregistrer</UButton>
        </template>
      </div>
    </template>
  </UModal>
</template>
