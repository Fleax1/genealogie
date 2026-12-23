<script setup lang="ts">
import { SEXES } from '../../../../core/edit/edit.ts'
import { sexLabel } from '../../../../core/text/labels.ts'
import type { NewPerson } from '../../../../core/edit/relatives.ts'
import DateField from './DateField.vue'
import PlaceField from './PlaceField.vue'

/** Champs d'une personne à ajouter. */
defineProps<{ places: readonly string[] }>()
const person = defineModel<NewPerson>({ required: true })
/** Une liste déroulante n'accepte pas de valeur vide. */
const NONE = 'none'
const sexItems = [{ value: NONE, label: sexLabel('') }, ...SEXES.map((value) => ({ value, label: sexLabel(value) }))]
</script>

<template>
  <div class="space-y-5">
    <div class="grid gap-4 sm:grid-cols-2">
      <UFormField label="Prénoms"><UInput v-model="person.given" size="lg" class="w-full" autocomplete="off" autofocus /></UFormField>
      <UFormField label="Nom de famille"><UInput v-model="person.surname" size="lg" class="w-full" autocomplete="off" /></UFormField>
    </div>
    <UFormField label="Sexe">
      <USelect :model-value="person.sex || NONE" :items="sexItems" class="w-48" @update:model-value="person.sex = $event === NONE ? '' : String($event)" />
    </UFormField>
    <div class="grid gap-4 sm:grid-cols-2">
      <DateField v-model="person.birth.date" label="Date de naissance" />
      <PlaceField v-model="person.birth.place" label="Lieu de naissance" :places="places" />
    </div>
    <USwitch v-model="person.isDead" label="Cette personne est décédée" />
    <div v-if="person.isDead" class="grid gap-4 sm:grid-cols-2">
      <DateField v-model="person.death.date" label="Date de décès" is-brief />
      <PlaceField v-model="person.death.place" label="Lieu de décès" :places="places" is-brief />
    </div>
  </div>
</template>
