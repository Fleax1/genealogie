<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { blankReading, READING_RESULT_LABELS, readingTest, type Reading, type ReadingResult } from '../../../core/research/journal.ts'
import { displayName } from '../../../core/text/names.ts'
import MissingTree from '../components/research/MissingTree.vue'
import ReadingEditor from '../components/research/ReadingEditor.vue'
import ReadingItem from '../components/research/ReadingItem.vue'
import ResearchTabs from '../components/research/ResearchTabs.vue'
import { todayText, useJournal, type ReadingTarget } from '../data/journal.ts'
import { useTreeData } from '../data/tree-data.ts'
import { formatNumber, summaryOf } from '../data/trees.ts'

/** Journal de recherche : les registres déjà lus. */
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, error: treeError, reload } = useTreeData(() => treeId)
const { isMine, journal, error, retry, remove } = useJournal(() => treeId)
const target = ref<ReadingTarget>()

const PAGE = 60
const limit = ref(PAGE)
const FILTERS = ['partial', 'nothing', 'found', 'unavailable'] as const
// Les filtres sont dans l'adresse : ils survivent à un aller-retour vers une fiche.
const query = ref(String(route.query.q ?? ''))
const result = ref<ReadingResult | 'all'>(FILTERS.find((one) => one === route.query.resultat) ?? 'all')
watch([query, result], ([q, own]) => {
  limit.value = PAGE
  return router.replace({ query: { ...(q.trim() && { q }), ...(own !== 'all' && { resultat: own }) } })
})
const readings = computed(() => journal.value?.readings ?? [])
const filters = computed(() => [
  { value: 'all' as const, label: 'Tous', count: readings.value.length },
  ...FILTERS.map((value) => ({ value, label: READING_RESULT_LABELS[value], count: readings.value.filter((one) => one.result === value).length })),
].filter(({ value, count }) => count > 0 || value === 'all' || value === result.value))
const found = computed(() => {
  const isFound = readingTest(query.value, (id) => {
    const person = tree.value?.personOf.get(id)
    return person ? displayName(person) : ''
  })
  return readings.value.filter((one) => (result.value === 'all' || one.result === result.value) && isFound(one))
})
const edit = ({ id, ...reading }: Reading) => (target.value = { id, reading })
</script>

<template>
  <MissingTree v-if="!summary || !isMine" />
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <ResearchTabs :tree-id="treeId" />
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0 flex-1 basis-72">
        <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Journal de recherche</h1>
        <p class="mt-1 max-w-prose text-muted">Les registres que tu as lus, même quand tu n’y as rien trouvé. L’appli ne t’y renvoie plus. Ce journal est privé : tes invités ne le voient pas.</p>
      </div>
      <UButton v-if="tree" icon="i-lucide-notebook-pen" @click="target = { reading: blankReading(todayText()) }">Noter un registre</UButton>
    </div>
    <UAlert v-if="error || (treeError && !tree)" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error || treeError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void (error ? retry() : reload()) }]" />
    <p v-else-if="!summary.import" class="text-muted">Cet arbre est vide.</p>
    <p v-else-if="!tree || !journal" class="appear-late py-8 text-center text-muted" role="status">Chargement du journal…</p>
    <div v-else-if="readings.length === 0" class="rounded-xl bg-default p-8 text-center ring ring-default">
      <h2 class="text-lg font-semibold text-highlighted">Ton journal est vide</h2>
      <p class="mx-auto mt-1 max-w-prose text-muted">Après avoir lu un registre, note-le ici, ou touche le carnet à côté d’un acte à trouver : la commune, les années et la personne sont déjà remplies.</p>
    </div>
    <template v-else>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex flex-wrap gap-2" role="group" aria-label="Lectures affichées">
          <UButton v-for="one in filters" :key="one.value" :color="result === one.value ? 'primary' : 'neutral'" :variant="result === one.value ? 'subtle' : 'outline'" :aria-pressed="result === one.value" @click="result = one.value">
            {{ one.label }} <span class="tabular-nums opacity-70">{{ formatNumber(one.count) }}</span>
          </UButton>
        </div>
        <UInput v-model="query" class="w-full sm:ml-auto sm:w-72" icon="i-lucide-search" aria-label="Chercher dans le journal" placeholder="Commune, cote ou personne" autocomplete="off" />
      </div>
      <p v-if="found.length === 0" class="text-muted">Aucune lecture ne correspond à ces filtres.</p>
      <ul v-else class="divide-y divide-default rounded-xl bg-default p-5 ring ring-default" aria-label="Journal de recherche">
        <ReadingItem v-for="reading in found.slice(0, limit)" :key="reading.id" :tree="tree" :reading="reading" @edit="edit(reading)" @remove="remove(reading)" />
      </ul>
      <div v-if="found.length > limit" class="text-center"><UButton color="neutral" variant="subtle" @click="limit += PAGE">Afficher la suite</UButton></div>
    </template>
    <ReadingEditor v-if="tree" v-model:target="target" :tree="tree" />
  </UContainer>
</template>
