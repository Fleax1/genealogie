<script setup lang="ts">
import { computed, ref } from 'vue'
import { isApproximate, type Located } from '../../../../core/places/gazetteer.ts'
import { searchKey } from '../../../../core/text/text.ts'
import type { MapEvent } from '../../../../core/places/map-events.ts'
import { doubtOf } from '../../ui/map.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { formatNumber, plural } from '../../data/trees.ts'

/** Tous les lieux de la carte, en liste. Ceux qu'il faut vérifier viennent d'abord. */
const props = defineProps<{ tree: LoadedTree; events: readonly MapEvent[]; placeOf: (place: number) => Located | undefined; canPlace: boolean }>()
const isOpen = defineModel<boolean>('open', { required: true })
defineEmits<{ show: [place: number]; place: [place: number] }>()

const PAGE = 100
const shown = ref(PAGE)
const search = ref('')
const rows = computed(() => {
  const counts = new Map<number, number>()
  for (const { place } of props.events) counts.set(place, (counts.get(place) ?? 0) + 1)
  return [...counts].map(([place, count]) => {
    const located = props.placeOf(place)
    return { place, count, located, text: props.tree.places[place]!, rank: !located ? 0 : isApproximate(located) ? 1 : 2 }
  }).sort((a, b) => a.rank - b.rank || b.count - a.count || a.text.localeCompare(b.text, 'fr'))
})
const found = computed(() => {
  const key = searchKey(search.value)
  return key ? rows.value.filter(({ text }) => searchKey(text).includes(key)) : rows.value
})
const HEADS = ['Non placés', 'Approximatifs', 'Placés']
const sections = computed(() => HEADS.map((title, rank) => ({ title, total: found.value.filter((row) => row.rank === rank).length, rows: found.value.slice(0, shown.value).filter((row) => row.rank === rank) })).filter(({ total }) => total > 0))
const noteOf = (located: Located | undefined) => {
  if (!located) return 'Nom non reconnu.'
  if (located.source && !isApproximate(located)) return located.source === 'manual' ? 'Placé à la main.' : 'Coordonnées données par le fichier.'
  return doubtOf(located) ?? located.name
}
</script>

<template>
  <USlideover v-model:open="isOpen" title="Lieux de l’arbre" :description="plural(rows.length, 'lieu cité', 'lieux cités')">
    <template #body>
      <UInput v-model="search" icon="i-lucide-search" size="lg" class="mb-4 w-full" placeholder="Chercher un lieu" aria-label="Chercher un lieu" autocomplete="off" />
      <section v-for="section in sections" :key="section.title" class="mb-6" :aria-label="section.title">
        <h3 class="mb-2 text-sm font-semibold text-highlighted">{{ section.title }} <span class="font-normal text-muted">({{ formatNumber(section.total) }})</span></h3>
        <ul class="divide-y divide-default rounded-lg bg-default ring ring-default">
          <li v-for="{ place, text, count, located } in section.rows" :key="place" class="flex items-start gap-2 p-3">
            <div class="min-w-0 flex-1">
              <button v-if="located" type="button" class="cursor-pointer text-left font-medium break-words text-primary hover:underline" @click="$emit('show', place)">{{ text }}</button>
              <p v-else class="font-medium break-words text-default">{{ text }}</p>
              <p class="text-sm text-muted">{{ plural(count, 'événement') }}. {{ noteOf(located) }}</p>
            </div>
            <UButton v-if="canPlace" color="neutral" variant="subtle" size="sm" icon="i-lucide-map-pin" :aria-label="`Placer ${text}`" @click="$emit('place', place)">Placer</UButton>
          </li>
        </ul>
      </section>
      <p v-if="found.length === 0" class="text-muted">Aucun lieu ne correspond.</p>
      <div v-if="found.length > shown" class="text-center"><UButton color="neutral" variant="subtle" @click="shown += PAGE">Afficher la suite</UButton></div>
    </template>
  </USlideover>
</template>
