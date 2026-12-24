<script setup lang="ts">
import { computed } from 'vue'
import { CASE_TEXT_MAX } from '../../../../core/research/cases.ts'
import { NAME_TYPES, SEXES } from '../../../../core/edit/edit.ts'
import type { AdoptionChoice } from '../../../../core/edit/adoption.ts'
import { nameTypeLabel, sexLabel } from '../../../../core/text/labels.ts'
import type { ProposalContent } from '../../../../core/proposals/proposals.ts'
import ActFieldset from '../acts/ActFieldset.vue'
import DateField from '../editor/DateField.vue'
import EventFields from '../editor/EventFields.vue'
import NewPersonFields from '../editor/NewPersonFields.vue'
import PedigreeSelect from '../editor/PedigreeSelect.vue'
import PlaceField from '../editor/PlaceField.vue'

/** Ce que dit une proposition, pour qui la corrige ou l'écrit. Qui elle concerne ne se change pas ici. */
defineProps<{ places: readonly string[]; /** Choix pour « Qui adopte ? ». Absents : ce qui est proposé ne change pas. */ adoptions?: readonly AdoptionChoice[] | undefined }>()
const content = defineModel<ProposalContent>({ required: true })
const relation = computed(() => (content.value.kind === 'person' || content.value.kind === 'link' ? content.value.relation : null))

const NONE = 'none'
const sexItems = [{ value: NONE, label: sexLabel('') }, ...SEXES.map((value) => ({ value, label: sexLabel(value) }))]
const typeItems = NAME_TYPES.map((value) => ({ value, label: nameTypeLabel(value) }))
</script>

<template>
  <NewPersonFields v-if="content.kind === 'person'" v-model="content.person" :places="places" />
  <EventFields v-else-if="content.kind === 'event'" v-model="content.event" :places="places" :adoptions="adoptions" />
  <ActFieldset v-else-if="content.kind === 'act'" v-model="content.fields" :repositories="[]" />
  <UFormField v-else-if="content.kind === 'note'" label="Note"><UTextarea v-model="content.text" size="lg" class="w-full" :rows="5" autoresize :maxrows="16" /></UFormField>
  <UFormField v-else-if="content.kind === 'hypothesis'" label="Hypothèse"><UTextarea v-model="content.text" size="lg" class="w-full" :rows="3" autoresize :maxrows="12" :maxlength="CASE_TEXT_MAX" /></UFormField>
  <template v-else-if="content.kind === 'clue'">
    <UFormField label="Ce que dit l’indice"><UTextarea v-model="content.text" size="lg" class="w-full" :rows="3" autoresize :maxrows="12" :maxlength="CASE_TEXT_MAX" /></UFormField>
    <UFormField label="Où il a été lu"><UInput v-model="content.reference" size="lg" class="w-full" autocomplete="off" /></UFormField>
    <UFormField label="Lien"><UInput v-model="content.link" size="lg" class="w-full" autocomplete="off" inputmode="url" placeholder="https://" /></UFormField>
  </template>
  <template v-else-if="content.kind === 'name'">
    <UFormField label="Sorte de nom"><USelect v-model="content.type" :items="typeItems" class="w-full" /></UFormField>
    <div class="grid gap-4 sm:grid-cols-2">
      <UFormField label="Prénoms"><UInput v-model="content.given" size="lg" class="w-full" autocomplete="off" /></UFormField>
      <UFormField label="Nom de famille"><UInput v-model="content.surname" size="lg" class="w-full" autocomplete="off" /></UFormField>
    </div>
  </template>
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
    <PlaceField v-model="relation.marriage.place" label="Lieu du mariage" :places="places" is-brief />
  </div>
  <UFormField v-else-if="relation" label="Filiation"><PedigreeSelect :model-value="relation.pedigree" @update:model-value="$event && (relation.pedigree = $event)" /></UFormField>
</template>
