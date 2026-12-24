<script setup lang="ts">
import { NAME_TYPES, SEXES, type NameInput } from '../../../../core/edit/edit.ts'
import { nameTypeLabel, sexLabel } from '../../../../core/text/labels.ts'

/** Noms et sexe d'une personne. Le premier nom est celui qui s'affiche partout. */
const names = defineModel<NameInput[]>('names', { required: true })
const sex = defineModel<string>('sex', { required: true })

/** Une liste déroulante n'accepte pas de valeur vide. */
const NONE = 'none'
const typeItems = (type: string, isMain: boolean) => [
  { value: NONE, label: isMain ? 'Non précisée' : nameTypeLabel(undefined) },
  ...[...new Set([...NAME_TYPES.filter((one) => one !== 'OTHER'), ...(type ? [type] : [])])].map((value) => ({ value, label: nameTypeLabel(value) })),
]
const sexItems = [{ value: NONE, label: sexLabel('') }, ...SEXES.map((value) => ({ value, label: sexLabel(value) }))]
/** Rien d'autre ne change le nom principal : un nom ajouté va toujours à la fin. */
const choose = (position: number) => (names.value = names.value.toSpliced(position, 1).toSpliced(0, 0, names.value[position]!))
const add = () => names.value.push({ at: null, given: '', surname: '', nickname: '', type: 'AKA' })
</script>

<template>
  <div class="space-y-6">
    <fieldset v-for="(name, position) in names" :key="position" class="space-y-4" :class="position > 0 && 'border-t border-default pt-5'">
      <legend :class="position > 0 || names.length === 1 ? 'sr-only' : 'mb-3 text-sm font-semibold text-highlighted'">{{ position === 0 ? 'Nom principal' : `Autre nom ${position}` }}</legend>
      <div class="flex items-end gap-2">
        <UFormField label="Sorte de nom" class="flex-1">
          <USelect :model-value="name.type || NONE" :items="typeItems(name.type, position === 0)" class="w-full" @update:model-value="name.type = $event === NONE ? '' : String($event)" />
        </UFormField>
        <UButton v-if="position > 0" color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Retirer l’autre nom ${position}`" title="Retirer" @click="names.splice(position, 1)" />
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Prénoms"><UInput v-model="name.given" size="lg" class="w-full" autocomplete="off" /></UFormField>
        <UFormField label="Nom de famille"><UInput v-model="name.surname" size="lg" class="w-full" autocomplete="off" /></UFormField>
      </div>
      <UButton v-if="position > 0" color="neutral" variant="link" icon="i-lucide-arrow-up-to-line" class="px-0" @click="choose(position)">En faire le nom principal</UButton>
      <UFormField v-if="position === 0 || name.nickname" label="Surnom ou prénom d’usage"><UInput v-model="name.nickname" class="w-full" autocomplete="off" /></UFormField>
    </fieldset>
    <UButton color="neutral" variant="subtle" size="sm" icon="i-lucide-plus" @click="add">Ajouter un autre nom</UButton>
    <UFormField label="Sexe">
      <USelect :model-value="sex || NONE" :items="sexItems" class="w-48" @update:model-value="sex = $event === NONE ? '' : String($event)" />
    </UFormField>
  </div>
</template>
