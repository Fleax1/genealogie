<script setup lang="ts">
import { hasText, needsType, type EventInput } from '../../../../core/edit/edit.ts'
import type { AdoptionChoice } from '../../../../core/edit/adoption.ts'
import AdoptionFields from './AdoptionFields.vue'
import DateField from './DateField.vue'
import NotesFields from './NotesFields.vue'
import PlaceField from './PlaceField.vue'

/** Champs d'un événement. */
defineProps<{ places: readonly string[]; adoptions?: readonly AdoptionChoice[] | undefined }>()
const event = defineModel<EventInput>({ required: true })

const VALUE_LABELS: Record<string, string> = {
  OCCU: 'Métier', EDUC: 'Études', TITL: 'Titre', NATI: 'Nationalité ou origine', RELI: 'Religion', DSCR: 'Description', PROP: 'Biens', RESI: 'Précision', EVEN: 'Description', FACT: 'Information',
}
</script>

<template>
  <div class="space-y-5">
    <AdoptionFields v-if="event.tag === 'ADOP'" v-model="event" :choices="adoptions" />
    <UFormField v-else-if="needsType(event.tag) || event.type" :label="needsType(event.tag) ? 'Nom' : 'Précision sur le type'" :help="needsType(event.tag) ? 'Par exemple : service militaire.' : undefined">
      <UInput v-model="event.type" size="lg" class="w-full" autocomplete="off" />
    </UFormField>
    <UFormField v-if="hasText(event.tag)" :label="VALUE_LABELS[event.tag] ?? 'Valeur'">
      <UTextarea v-model="event.value" size="lg" class="w-full" :rows="1" autoresize :maxrows="8" />
    </UFormField>
    <DateField v-model="event.date" />
    <PlaceField v-model="event.place" :places="places" />
    <UFormField v-if="event.tag === 'DEAT' || event.cause" label="Cause">
      <UInput v-model="event.cause" size="lg" class="w-full" autocomplete="off" />
    </UFormField>
    <fieldset>
      <legend class="mb-2 text-sm font-medium text-default">Notes</legend>
      <NotesFields v-model="event.notes" />
    </fieldset>
  </div>
</template>
