<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import type { RoadmapRequest } from '../../../core/print-roadmap.ts'
import { HOME_PAPERS, type Paper, type TextSize, type Theme } from '../../../core/print.ts'
import { printRoadmap } from '../api.ts'
import PrintPreview from '../components/PrintPreview.vue'
import RoadmapTree from '../components/RoadmapTree.vue'
import { layout, textSizes, themes } from '../print-layout.ts'
import { useRoadmap } from '../roadmap.ts'
import { plural } from '../trees.ts'

/** La feuille de route en PDF, avec les choix faits sur son écran. */
const route = useRoute()
const { mine, chosen, filter, change, errands, stops, isReady } = useRoadmap()

const ALL = 'tous'
const repositories = computed(() => [
  { value: ALL, label: 'Tous les dépôts' }, ...stops.value.map(({ repository: { key, title }, count }) => ({ value: key, label: `${title}, ${plural(count, 'acte')}` })),
])
const repository = computed(() => repositories.value.find(({ value }) => value === route.query.depot)?.value ?? ALL)
/** Seul un arbre dessiné a une affiche. */
const paper = computed(() => HOME_PAPERS.find((one) => one === layout.value.paper) ?? 'a4')
const papers = [{ value: 'a4', label: 'A4' }, { value: 'a3', label: 'A3, à l’horizontale' }]
const request = computed((): RoadmapRequest => ({
  subject: { treeIds: chosen.value.map(({ id }) => id), ...filter.value, ...(repository.value !== ALL && { repository: repository.value }) },
  paper: paper.value, theme: layout.value.theme, textSize: layout.value.textSize,
}))
const wanted = computed(() => (isReady.value && stops.value.length > 0 ? JSON.stringify([request.value, chosen.value.map(({ version }) => version)]) : undefined))
const print = (signal: AbortSignal) => printRoadmap(request.value, signal)
const todo = computed(() => (isReady.value && stops.value.length === 0 ? 'Aucun acte à chercher avec ces choix.' : ''))
const back = computed(() => ({ name: 'roadmap', query: Object.fromEntries(Object.entries(route.query).filter(([key]) => key !== 'depot')) }))
</script>

<template>
  <UContainer as="main" class="flex-1 py-10">
    <UButton color="neutral" variant="link" icon="i-lucide-arrow-left" class="px-0" :to="back">Feuille de route</UButton>
    <h1 class="mt-1 text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Imprimer la feuille de route</h1>
    <p class="mt-2 max-w-prose text-muted">Une case à cocher par acte, et de la place pour noter la cote et la vue.</p>
    <RoadmapTree v-for="one in chosen" :key="one.id" class="mt-6" :summary="one" @ready="$event ? errands.set(one.id, $event) : errands.delete(one.id)" />
    <div v-if="mine.length > 0" class="mt-8 grid items-start gap-x-10 gap-y-8 grid-cols-[minmax(0,1fr)] lg:grid-cols-[20rem_minmax(0,1fr)]">
      <form class="space-y-4" @submit.prevent>
        <p class="text-sm text-muted">{{ chosen.length > 1 ? 'Arbres' : 'Arbre' }} : {{ chosen.map(({ name }) => name).join(', ') }}</p>
        <UFormField label="Dépôt"><USelect :model-value="repository" :items="repositories" size="lg" class="w-full" @update:model-value="change({ depot: $event === ALL ? '' : String($event) })" /></UFormField>
        <UFormField label="Papier"><USelect :model-value="paper" :items="papers" size="lg" class="w-full" @update:model-value="layout = { ...layout, paper: $event as Paper }" /></UFormField>
        <UFormField label="Style"><USelect :model-value="layout.theme" :items="themes" size="lg" class="w-full" @update:model-value="layout = { ...layout, theme: $event as Theme }" /></UFormField>
        <UFormField label="Taille du texte"><USelect :model-value="layout.textSize" :items="textSizes" size="lg" class="w-full" @update:model-value="layout = { ...layout, textSize: $event as TextSize }" /></UFormField>
      </form>
      <PrintPreview :wanted="wanted" :print="print" :todo="todo" :paper="paper" />
    </div>
  </UContainer>
</template>
