<script setup lang="ts">
import { computed, ref } from 'vue'
import { displayName } from '../../../../core/text/names.ts'
import { searchPeople } from '../../../../core/tree/search.ts'
import type { LoadedTree } from '../../data/tree-data.ts'

/** Plusieurs personnes de l'arbre. Une personne supprimée depuis reste citée, jusqu'à ce qu'on la retire. */
const props = defineProps<{ tree: LoadedTree; label: string; help?: string; max: number }>()
const ids = defineModel<number[]>({ required: true })
const RESULTS = 7
const search = ref('')
const nameOf = (id: number) => {
  const person = props.tree.personOf.get(id)
  return person ? displayName(person) : 'Personne retirée de l’arbre'
}
const items = computed(() => {
  if (search.value.trim() === '') return []
  return searchPeople(props.tree.searchIndex(), search.value, RESULTS + ids.value.length).results.filter(({ person }) => !ids.value.includes(person.id)).slice(0, RESULTS).map(({ person }) => ({
    label: displayName(person), description: person.life ?? '', icon: 'i-lucide-user-round',
    onSelect: () => {
      ids.value = [...ids.value, person.id]
      search.value = ''
    },
  }))
})
</script>

<template>
  <UFormField :label="label" :help="help">
    <div class="space-y-2">
      <ul v-if="ids.length > 0" class="flex flex-wrap gap-1.5" :aria-label="label">
        <li v-for="id in ids" :key="id" class="flex max-w-full items-center rounded-md bg-elevated pl-2.5">
          <span class="min-w-0 truncate text-sm font-medium text-highlighted">{{ nameOf(id) }}</span>
          <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="`Retirer ${nameOf(id)}`" @click="ids = ids.filter((one) => one !== id)" />
        </li>
      </ul>
      <UInputMenu
        v-if="ids.length < max" v-model:search-term="search" :model-value="undefined" :items="items" ignore-filter open-on-focus :reset-search-term-on-blur="false" size="lg" class="w-full" icon="i-lucide-search"
        trailing-icon="" :aria-label="`Ajouter : ${label}`" placeholder="Prénom et nom" autocomplete="off"
      >
        <template #empty>{{ search.trim() === '' ? 'Tape un prénom ou un nom.' : 'Personne ne correspond.' }}</template>
      </UInputMenu>
    </div>
  </UFormField>
</template>
