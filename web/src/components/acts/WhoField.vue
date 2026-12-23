<script setup lang="ts">
import { computed, ref } from 'vue'
import { splitName } from '../../../../core/edit/act-form.ts'
import type { CitedPerson } from '../../../../core/edit/act-entry.ts'
import { SEXES } from '../../../../core/edit/edit.ts'
import { sexLabel } from '../../../../core/text/labels.ts'
import { displayName } from '../../../../core/text/names.ts'
import { blankPerson } from '../../../../core/edit/relative-choices.ts'
import { searchPeople } from '../../../../core/tree/search.ts'
import type { LoadedTree } from '../../data/tree-data.ts'

/** Une personne : quelqu'un de l'arbre, une nouvelle fiche, ou un simple nom. Tout se fait au clavier. */
const props = defineProps<{ tree: LoadedTree; label: string; /** Nom de famille proposé pour une nouvelle fiche. */ surname?: string | undefined; canName?: boolean; /** Père, mère : le rôle dit déjà le sexe. */ knowsSex?: boolean; autofocus?: boolean }>()
const who = defineModel<CitedPerson['who'] | undefined>({ required: true })
/** Texte tapé, pas encore choisi dans la liste. */
const search = defineModel<string>('search', { default: '' })
const RESULTS = 7
const NONE = 'none'
const sexItems = [{ value: NONE, label: 'Sexe non indiqué' }, ...SEXES.map((value) => ({ value, label: sexLabel(value) }))]

const known = computed(() => (who.value && 'id' in who.value ? props.tree.personOf.get(who.value.id) : undefined))
const created = computed(() => (who.value && 'person' in who.value ? who.value.person : undefined))
const named = computed(() => (who.value && 'name' in who.value ? who.value : undefined))
const justMade = ref(false)

function choose(next: CitedPerson['who']) {
  who.value = next
  search.value = ''
  justMade.value = !('id' in next)
}
const items = computed(() => {
  const text = search.value.trim()
  if (text === '') return []
  const parts = splitName(text)
  const found = searchPeople(props.tree.searchIndex(), text, RESULTS).results
  return [
    ...found.map(({ person }) => ({ label: displayName(person), description: person.life ?? '', icon: 'i-lucide-user-round', onSelect: () => choose({ id: person.id }) })),
    { label: `Créer la fiche de « ${text} »`, icon: 'i-lucide-user-round-plus', onSelect: () => choose({ person: { ...blankPerson(), given: parts.given, surname: parts.surname || (props.surname ?? '') } }) },
    ...(props.canName ? [{ label: `Citer seulement le nom « ${text} »`, icon: 'i-lucide-text-cursor-input', onSelect: () => choose({ name: text }) }] : []),
  ]
})
</script>

<template>
  <div v-if="known" class="flex min-h-10 items-center justify-between gap-2 rounded-md bg-elevated py-1 pr-1 pl-3">
    <p class="min-w-0"><span class="font-medium break-words text-highlighted">{{ displayName(known) }}</span> <span class="text-sm text-muted tabular-nums">{{ known.life }}</span></p>
    <UButton color="neutral" variant="ghost" size="sm" :aria-label="`Changer : ${label}`" @click="who = undefined">Changer</UButton>
  </div>
  <div v-else-if="created" class="flex flex-wrap items-end gap-2">
    <UFormField label="Prénoms" class="min-w-0 flex-1" size="sm"><UInput v-model="created.given" size="lg" class="w-full" autocomplete="off" :autofocus="justMade" /></UFormField>
    <UFormField label="Nom de famille" class="min-w-0 flex-1" size="sm"><UInput v-model="created.surname" size="lg" class="w-full" autocomplete="off" /></UFormField>
    <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="`Changer : ${label}`" title="Changer" @click="who = undefined" />
    <USelect v-if="!knowsSex" :model-value="created.sex || NONE" :items="sexItems" size="lg" class="w-full sm:w-48" :aria-label="`Sexe : ${label}`" @update:model-value="created.sex = $event === NONE ? '' : String($event)" />
  </div>
  <div v-else-if="named" class="flex items-end gap-2">
    <UFormField label="Nom, sans fiche" class="min-w-0 flex-1" size="sm"><UInput v-model="named.name" size="lg" class="w-full" autocomplete="off" :autofocus="justMade" /></UFormField>
    <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="`Changer : ${label}`" title="Changer" @click="who = undefined" />
  </div>
  <UInputMenu
    v-else v-model:search-term="search" :model-value="undefined" :items="items" ignore-filter open-on-focus :reset-search-term-on-blur="false" size="lg" class="w-full" icon="i-lucide-search"
    trailing-icon="" :aria-label="label" placeholder="Prénom et nom" autocomplete="off" :autofocus="autofocus"
  >
    <template #empty>Tape un prénom ou un nom.</template>
  </UInputMenu>
</template>
