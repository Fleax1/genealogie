<script setup lang="ts">
import { computed } from 'vue'
import type { Facts, Sex, StatisticsFilter } from '../../../../core/statistics/statistics.ts'
import { centuryLabel, SCOPE_LABELS, SCOPES, SEX_LABELS, type Scope } from '../../../../core/statistics/stat-source.ts'

/** Réglages d'une sélection : sexe, siècle de naissance, commune, et personnes de départ pour la seconde. */
const props = defineProps<{ facts: Facts; filter: StatisticsFilter; scope?: Scope; hasRoot?: boolean }>()
const emit = defineEmits<{ change: [change: Partial<StatisticsFilter & { scope: Scope }>] }>()

const sexes = [{ value: 'all', label: 'Hommes et femmes' }, ...(['M', 'F', 'U'] as const).map((value) => ({ value, label: SEX_LABELS[value] }))]
const scopes = computed(() => SCOPES.filter((scope) => props.hasRoot || scope === 'same' || scope === 'all').map((value) => ({ value, label: SCOPE_LABELS[value] })))
const centuries = computed(() => {
  const known = new Set(props.facts.people.map(({ century }) => century ?? ('none' as const)))
  if (props.filter.century !== undefined) known.add(props.filter.century)
  const numbers = [...known].filter((one) => one !== 'none').sort((a, b) => a - b)
  return [
    { value: 'all', label: 'Toutes les naissances' }, ...numbers.map((one) => ({ value: String(one), label: `Nés au ${centuryLabel(one)} siècle` })),
    ...(known.has('none') ? [{ value: 'none', label: 'Naissance non datée' }] : []),
  ]
})
const isFiltered = computed(() => props.filter.sex !== undefined || props.filter.century !== undefined || props.filter.place.trim() !== '')
</script>

<template>
  <USelect v-if="scope" class="max-sm:w-full sm:w-52" :model-value="scope" :items="scopes" aria-label="Personnes comparées" @update:model-value="emit('change', { scope: $event as Scope })" />
  <USelect class="max-sm:flex-1 sm:w-48" :model-value="filter.sex ?? 'all'" :items="sexes" aria-label="Sexe" @update:model-value="emit('change', { sex: $event === 'all' ? undefined : ($event as Sex) })" />
  <USelect
    class="max-sm:flex-1 sm:w-52" :model-value="String(filter.century ?? 'all')" :items="centuries" aria-label="Période de naissance"
    @update:model-value="emit('change', { century: $event === 'all' ? undefined : $event === 'none' ? 'none' : Number($event) })"
  />
  <UInput class="max-sm:w-full sm:w-48" :model-value="filter.place" icon="i-lucide-map-pin" placeholder="Commune" aria-label="Filtrer par commune" autocomplete="off" @update:model-value="emit('change', { place: String($event) })" />
  <UButton v-if="isFiltered" color="neutral" variant="ghost" icon="i-lucide-eraser" @click="emit('change', { sex: undefined, century: undefined, place: '' })">Tout effacer</UButton>
</template>
