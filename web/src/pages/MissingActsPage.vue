<script lang="ts">
const PAGE = 60
/** Nombre de lignes affichées, par arbre : revenir d'une fiche retrouve la liste comme elle était. */
const shownCounts = new Map<number, number>()
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BRANCH_LABELS, BRANCHES } from '../../../core/tree/ancestors.ts'
import { ACT_ORDERS, emptyActFilter, filterActs, groupActs, missingActs, type ActFilter, type ActGroup, type ActOrder } from '../../../core/research/missing-acts.ts'
import { PERIOD_FIELDS } from '../../../core/tree/periods.ts'
import { readingFor } from '../../../core/research/research.ts'
import { listByName } from '../../../core/tree/search.ts'
import { canModify } from '../../../core/sharing/sharing.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import ActToFind from '../components/research/ActToFind.vue'
import MissingTree from '../components/research/MissingTree.vue'
import PersonLink from '../components/person/PersonLink.vue'
import ReadingEditor from '../components/research/ReadingEditor.vue'
import ResearchTabs from '../components/research/ResearchTabs.vue'
import YearsField from '../components/research/YearsField.vue'
import { todayText, useJournal, type ReadingTarget } from '../data/journal.ts'
import { today, useMissing } from '../data/missing.ts'
import { entryOf } from '../data/research.ts'
import { useTreeData } from '../data/tree-data.ts'
import { formatNumber, plural, summaryOf } from '../data/trees.ts'

/** Tous les actes qui manquent dans l'arbre, collatéraux compris. */
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { error, reload } = useTreeData(() => treeId)
const { tree, statusesOf, periodsOf } = useMissing(() => treeId)
const { ancestors, isKept, isOn } = useAncestorFilter(() => treeId)
const { check, isMine, isPending } = useJournal(() => treeId)
const target = ref<ReadingTarget>()

const KINDS = [{ value: 'all', label: 'Tous les actes' }, { value: 'birth', label: 'Naissances, baptêmes' }, { value: 'marriage', label: 'Mariages' }, { value: 'death', label: 'Décès, sépultures' }]
const ORDER_LABELS: Record<ActOrder, string> = { name: 'Par personne', commune: 'Par commune', date: 'Par période' }
const orders = ACT_ORDERS.map((value) => ({ value, label: ORDER_LABELS[value] }))
const branches = [{ value: 'all', label: 'Toutes les branches' }, ...BRANCHES.map((value) => ({ value, label: BRANCH_LABELS[value] }))]

// Les filtres sont dans l'adresse : ils survivent à un aller-retour vers une fiche.
const readYear = (value: unknown) => (typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : null)
const filter = ref<ActFilter>({
  text: String(route.query.q ?? ''), field: PERIOD_FIELDS.find((one) => one === route.query.sorte) ?? 'all', branch: BRANCHES.find((one) => one === route.query.branche) ?? 'all',
  from: readYear(route.query.de), to: readYear(route.query.a),
})
const order = ref<ActOrder>(ACT_ORDERS.find((one) => one === route.query.ordre) ?? 'name')
const isSearched = ref(route.query.etat === 'cherches')
const shown = ref(shownCounts.get(treeId) ?? PAGE)
watch(shown, (count) => shownCounts.set(treeId, count))
watch([filter, order, isSearched], () => {
  shown.value = PAGE
  const { text, field, branch, from, to } = filter.value
  return router.replace({ query: {
    ...(text.trim() && { q: text }), ...(field !== 'all' && { sorte: field }), ...(branch !== 'all' && { branche: branch }), ...(from !== null && { de: String(from) }), ...(to !== null && { a: String(to) }),
    ...(order.value !== 'name' && { ordre: order.value }), ...(isSearched.value && { etat: 'cherches' }),
  } })
}, { deep: true })
/** Une année en cours de frappe ne filtre pas encore. */
const whole = (year: number | null) => (year !== null && year >= 1000 ? year : null)

const all = computed(() => {
  if (!tree.value || !statusesOf.value || !periodsOf.value || isPending.value) return undefined
  const ids = listByName(tree.value.searchIndex(), isKept.value).map(({ id }) => id)
  return missingActs({ tree: tree.value, statusesOf: statusesOf.value, periodsOf: periodsOf.value, today: today(), checkJournal: check.value }, ids)
})
const found = computed(() => (all.value && tree.value ? filterActs(all.value, tree.value, { ...filter.value, from: whole(filter.value.from), to: whole(filter.value.to) }, ancestors.value) : []))
const parts = computed(() => ({ todo: found.value.filter((row) => !row.isSearched), searched: found.value.filter((row) => row.isSearched) }))
const rows = computed(() => (isSearched.value ? parts.value.searched : parts.value.todo))
const groups = computed(() => groupActs(rows.value, order.value))
const hasSearched = computed(() => isSearched.value || all.value?.some((row) => row.isSearched))
/** Les premières lignes, avec le titre de leur groupe. */
const visible = computed(() => {
  const list: (ActGroup & { total: number })[] = []
  let left = shown.value
  for (const { title, rows: own } of groups.value) {
    if (left <= 0) break
    list.push({ title, rows: own.slice(0, left), total: own.length })
    left -= own.length
  }
  return list
})
const isFiltered = computed(() => JSON.stringify(filter.value) !== JSON.stringify(emptyActFilter()))
const titleOf = (title: string) => title || (order.value === 'commune' ? 'Commune inconnue' : 'Période inconnue')
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <ResearchTabs :tree-id="treeId" />
    <div>
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Actes manquants</h1>
      <p class="mt-1 max-w-prose text-muted">
        Chaque naissance, mariage et décès qui n’a pas encore son acte, {{ isOn ? 'pour tes ancêtres directs' : 'pour tout l’arbre, frères et sœurs compris' }}.
      </p>
    </div>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="tree && all">
      <div class="flex flex-wrap items-end gap-3">
        <UInput v-model="filter.text" icon="i-lucide-search" size="lg" class="w-full sm:w-72" placeholder="Nom ou commune" aria-label="Filtrer par nom ou commune" autocomplete="off" />
        <USelect v-model="filter.field" :items="KINDS" size="lg" class="w-full sm:w-52" aria-label="Sorte d’acte" />
        <USelect v-if="ancestors" v-model="filter.branch" :items="branches" size="lg" class="w-full sm:w-52" aria-label="Branche" />
        <YearsField v-model:from="filter.from" v-model:to="filter.to" label="Années" />
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <template v-if="hasSearched">
          <UButton :color="isSearched ? 'neutral' : 'primary'" :variant="isSearched ? 'outline' : 'subtle'" :aria-pressed="!isSearched" @click="isSearched = false">À chercher <span class="tabular-nums opacity-70">{{ formatNumber(parts.todo.length) }}</span></UButton>
          <UButton :color="isSearched ? 'primary' : 'neutral'" :variant="isSearched ? 'subtle' : 'outline'" :aria-pressed="isSearched" @click="isSearched = true">Déjà cherchés <span class="tabular-nums opacity-70">{{ formatNumber(parts.searched.length) }}</span></UButton>
        </template>
        <p class="text-sm text-muted tabular-nums" role="status">{{ plural(rows.length, 'acte') }}</p>
        <UButton v-if="isFiltered" color="neutral" variant="ghost" size="sm" icon="i-lucide-x" @click="filter = emptyActFilter()">Effacer les filtres</UButton>
        <USelect v-model="order" :items="orders" size="lg" class="w-full sm:ml-auto sm:w-48" aria-label="Classement" icon="i-lucide-arrow-down-wide-narrow" />
      </div>
      <p v-if="rows.length === 0" class="text-muted">{{ all.length > 0 ? 'Aucun acte ne correspond à ces filtres.' : 'Aucun acte ne manque.' }}</p>
      <section v-for="group in visible" :key="group.title" class="space-y-3" :aria-label="order === 'name' ? 'Actes manquants' : titleOf(group.title)">
        <h2 v-if="order !== 'name'" class="text-lg font-semibold break-words text-highlighted">{{ titleOf(group.title) }} <span class="text-sm font-normal text-muted tabular-nums">{{ plural(group.total, 'acte') }}</span></h2>
        <ul class="divide-y divide-default rounded-xl bg-default p-5 ring ring-default">
          <li v-for="{ key, personIds, act } in group.rows" :key="key" class="grid gap-x-6 gap-y-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
            <div class="min-w-0">
              <p class="break-words"><PersonLink :tree="tree" :person-id="personIds[0]!" /></p>
              <p v-if="tree.personOf.get(personIds[0]!)?.life" class="text-sm text-muted tabular-nums">{{ tree.personOf.get(personIds[0]!)!.life }}</p>
            </div>
            <ActToFind :tree="tree" :act="act" />
            <div class="flex items-start gap-1 sm:justify-end">
              <UButton v-if="canModify(summary.access)" color="neutral" variant="subtle" icon="i-lucide-file-plus-2" :to="entryOf(treeId, personIds[0]!, act)">Saisir l’acte</UButton>
              <UButton v-if="isMine" color="neutral" variant="ghost" icon="i-lucide-notebook-pen" aria-label="Noter un registre lu" title="Noter un registre lu" @click="target = { reading: readingFor(act, personIds[0]!, todayText()) }" />
            </div>
          </li>
        </ul>
      </section>
      <div v-if="rows.length > shown" class="text-center">
        <UButton color="neutral" variant="subtle" size="lg" @click="shown += PAGE">Afficher la suite ({{ formatNumber(shown) }} sur {{ formatNumber(rows.length) }})</UButton>
      </div>
      <ReadingEditor v-if="isMine" v-model:target="target" :tree="tree" />
    </template>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>
  </UContainer>
</template>
