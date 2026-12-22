<script setup lang="ts">
import { computed, useId } from 'vue'
import { formatDate } from '../../../core/date-format.ts'
import { readDateInput } from '../../../core/date-input.ts'
import { hasText, needsType, type EventInput } from '../../../core/edit.ts'
import { searchKey } from '../../../core/text.ts'
import NotesFields from './NotesFields.vue'

/** Champs d'un événement. La date se lit au fil de la frappe : l'appli dit ce qu'elle a compris. */
const props = defineProps<{ places: readonly string[] }>()
const event = defineModel<EventInput>({ required: true })

const understood = computed(() => {
  const text = event.value.date.trim()
  const date = text === '' ? undefined : readDateInput(text)
  return date === undefined ? undefined : formatDate(date)
})
const dateHelp = computed(() => {
  if (event.value.date.trim() === '') return 'Par exemple : 12 mars 1802, vers 1780, avant 1820, 14 brumaire an IX.'
  return understood.value === undefined
    ? 'Date non comprise. Elle sera gardée telle quelle, sans servir aux calculs.'
    : `Compris : ${understood.value}`
})

const VALUE_LABELS: Record<string, string> = {
  OCCU: 'Métier', EDUC: 'Études', TITL: 'Titre', NATI: 'Nationalité ou origine', RELI: 'Religion', DSCR: 'Description', PROP: 'Biens', RESI: 'Précision', EVEN: 'Description', FACT: 'Information',
}

const MAX_SUGGESTIONS = 8
const listId = useId()
/** Lieux déjà écrits dans l'arbre, pour garder la même orthographe. */
const suggestions = computed(() => {
  const key = searchKey(event.value.place)
  if (key.length < 2) return []
  const found: string[] = []
  for (const place of props.places) {
    if (place !== event.value.place && searchKey(place).includes(key)) found.push(place)
    if (found.length === MAX_SUGGESTIONS) break
  }
  return found
})
</script>

<template>
  <div class="space-y-5">
    <UFormField v-if="needsType(event.tag) || event.type" :label="needsType(event.tag) ? 'Nom' : 'Précision sur le type'" :help="needsType(event.tag) ? 'Par exemple : service militaire.' : undefined">
      <UInput v-model="event.type" size="lg" class="w-full" autocomplete="off" />
    </UFormField>
    <UFormField v-if="hasText(event.tag)" :label="VALUE_LABELS[event.tag] ?? 'Valeur'">
      <UTextarea v-model="event.value" size="lg" class="w-full" :rows="1" autoresize :maxrows="8" />
    </UFormField>
    <UFormField label="Date" :help="dateHelp" :ui="{ help: event.date.trim() === '' ? '' : understood === undefined ? 'text-warning' : 'text-primary' }">
      <UInput v-model="event.date" size="lg" class="w-full" autocomplete="off" />
    </UFormField>
    <UFormField label="Lieu" help="De la commune au pays, séparés par des virgules.">
      <UInput v-model="event.place" size="lg" class="w-full" autocomplete="off" :list="listId" />
      <datalist :id="listId"><option v-for="place in suggestions" :key="place" :value="place" /></datalist>
    </UFormField>
    <UFormField v-if="event.tag === 'DEAT' || event.cause" label="Cause">
      <UInput v-model="event.cause" size="lg" class="w-full" autocomplete="off" />
    </UFormField>
    <fieldset>
      <legend class="mb-2 text-sm font-medium text-default">Notes</legend>
      <NotesFields v-model="event.notes" />
    </fieldset>
  </div>
</template>
