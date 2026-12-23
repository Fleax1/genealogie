<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { blankCase, CASE_STATE_LABELS, CASE_STATES, peopleOfCase, questionAbout, type CaseState } from '../../../core/research/cases.ts'
import { relativesOf } from '../../../core/tree/compact.ts'
import { displayName } from '../../../core/text/names.ts'
import CaseEditor from '../components/research/CaseEditor.vue'
import MissingTree from '../components/research/MissingTree.vue'
import PersonLink from '../components/person/PersonLink.vue'
import ResearchTabs from '../components/research/ResearchTabs.vue'
import { useCases, type CaseTarget } from '../data/cases.ts'
import { useTreeData } from '../data/tree-data.ts'
import { formatDate, formatNumber, plural, summaryOf } from '../data/trees.ts'

/** Dossiers d'énigme d'un arbre. `?personne=` : ceux d'une personne, ou un nouveau si elle n'en a pas. */
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, error: treeError, reload } = useTreeData(() => treeId)
const { isMine, cases, error, retry } = useCases(() => treeId)
const target = ref<CaseTarget>()

const about = computed(() => (/^\d+$/.test(String(route.query.personne)) ? Number(route.query.personne) : undefined))
const person = computed(() => (about.value === undefined ? undefined : tree.value?.personOf.get(about.value)))
const state = ref<CaseState | 'all'>(CASE_STATES.find((one) => one === route.query.etat) ?? 'all')
watch(state, (own) => router.replace({ query: { ...route.query, etat: own === 'all' ? undefined : own } }))

const own = computed(() => (cases.value ?? []).filter((one) => !person.value || peopleOfCase(one).includes(person.value.id)))
const filters = computed(() => [
  { value: 'all' as const, label: 'Toutes', count: own.value.length },
  ...CASE_STATES.map((value) => ({ value, label: CASE_STATE_LABELS[value], count: own.value.filter((one) => one.state === value).length })),
].filter(({ value, count }) => count > 0 || value === 'all' || value === state.value))
const found = computed(() => own.value.filter((one) => state.value === 'all' || one.state === state.value))

/** Parents à chercher : ceux que la page d'avant désigne, ou ceux que l'arbre ne connaît pas. */
function wantedParents(id: number) {
  const both = ['father', 'mother'] as const
  if (typeof route.query.cherche === 'string') return both.filter((one) => (route.query.cherche as string).split(',').includes(one))
  const known = relativesOf(tree.value!, id).parents.flatMap(({ people }) => people)
  if (known.some(({ sex }) => sex !== 'M' && sex !== 'F')) return []
  return both.filter((one) => !known.some(({ sex }) => sex === (one === 'father' ? 'M' : 'F')))
}
function start() {
  const one = person.value
  target.value = { kind: 'case', input: { ...blankCase(), ...(one && { personIds: [one.id], question: questionAbout(displayName(one), wantedParents(one.id)) }) } }
}
// Venu d'une personne sans énigme : la saisie s'ouvre d'elle-même, une seule fois.
const stop = watch([cases, person], () => {
  if (!cases.value || !tree.value) return
  if (person.value && own.value.length === 0) {
    start()
    void router.replace({ query: {} })
  }
  queueMicrotask(() => stop())
}, { immediate: true })
const COLORS = { open: 'info', paused: 'warning', solved: 'success' } as const
</script>

<template>
  <MissingTree v-if="!summary || !isMine" />
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <ResearchTabs :tree-id="treeId" />
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0 flex-1 basis-72">
        <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Énigmes</h1>
        <p class="mt-1 max-w-prose text-muted">Une question qui résiste, tes hypothèses, et ce qui les appuie ou les contredit. Mets une énigme en pause, reprends-la plus tard. Tes invités ne les voient pas.</p>
      </div>
      <UButton v-if="tree" icon="i-lucide-puzzle" @click="start">Nouvelle énigme</UButton>
    </div>
    <UAlert v-if="(error && !cases) || (treeError && !tree)" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error || treeError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void (error ? retry() : reload()) }]" />
    <p v-else-if="!summary.import" class="text-muted">Cet arbre est vide.</p>
    <p v-else-if="!tree || !cases" class="appear-late py-8 text-center text-muted" role="status">Chargement des énigmes…</p>
    <div v-else-if="cases.length === 0" class="rounded-xl bg-default p-8 text-center ring ring-default">
      <h2 class="text-lg font-semibold text-highlighted">Aucune énigme pour l’instant</h2>
      <p class="mx-auto mt-1 max-w-prose text-muted">Commence par une question précise, comme « Qui est le père de Jean ? ». Tu peux aussi partir du bouton « Ouvrir une énigme », à côté d’un ancêtre à remonter ou sur une fiche.</p>
    </div>
    <template v-else>
      <p v-if="person" class="flex flex-wrap items-center gap-x-3 gap-y-2 text-default">Énigmes sur {{ displayName(person) }} <UButton color="neutral" variant="subtle" size="sm" icon="i-lucide-x" :to="{ name: 'cases', params: { treeId } }">Voir toutes les énigmes</UButton></p>
      <div class="flex flex-wrap gap-2" role="group" aria-label="Énigmes affichées">
        <UButton v-for="one in filters" :key="one.value" :color="state === one.value ? 'primary' : 'neutral'" :variant="state === one.value ? 'subtle' : 'outline'" :aria-pressed="state === one.value" @click="state = one.value">
          {{ one.label }} <span class="tabular-nums opacity-70">{{ formatNumber(one.count) }}</span>
        </UButton>
      </div>
      <p v-if="found.length === 0" class="text-muted">Aucune énigme dans cet état.</p>
      <ul v-else class="grid gap-4 lg:grid-cols-2" aria-label="Énigmes">
        <li v-for="one in found" :key="one.id" class="min-w-0 space-y-2 rounded-xl bg-default p-5 ring ring-default">
          <div class="flex items-start justify-between gap-3">
            <h2 class="min-w-0 text-lg font-semibold break-words"><RouterLink :to="{ name: 'case', params: { treeId, caseId: one.id } }" class="rounded-sm text-highlighted hover:text-primary hover:underline">{{ one.question }}</RouterLink></h2>
            <UBadge class="shrink-0" :color="COLORS[one.state]" variant="subtle">{{ CASE_STATE_LABELS[one.state] }}</UBadge>
          </div>
          <p v-if="one.personIds.some((id) => tree!.personOf.has(id))" class="text-sm break-words"><template v-for="(id, rank) in one.personIds.filter((each) => tree!.personOf.has(each))" :key="id">{{ rank > 0 ? ', ' : '' }}<PersonLink :tree="tree" :person-id="id" /></template></p>
          <p v-if="one.note" class="line-clamp-2 text-sm break-words text-default">{{ one.note }}</p>
          <p class="text-sm text-muted tabular-nums">{{ plural(one.hypotheses.length, 'hypothèse') }}, {{ plural(one.clues.length, 'indice') }}. Modifiée le {{ formatDate(one.updatedAt) }}.</p>
        </li>
      </ul>
    </template>
    <CaseEditor v-if="tree" v-model:target="target" :tree="tree" @opened="router.push({ name: 'case', params: { treeId, caseId: $event } })" />
  </UContainer>
</template>
