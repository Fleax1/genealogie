<script lang="ts">
const PAGE = 120
/** Ce qui est affiché, par arbre : revenir d'une fiche retrouve la liste comme elle était. `from` : première personne montrée. */
const views = new Map<number, { from: number; count: number }>()
/** En dessous, la liste se parcourt sans raccourci. */
const MIN_FOR_LETTERS = 40
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { letterOf, lettersOf, listByName, searchPeople, type SearchablePerson } from '../../../core/search.ts'
import { communeOf } from '../../../core/statistics.ts'
import MissingTree from '../components/MissingTree.vue'
import PersonCard from '../components/PersonCard.vue'
import { useAncestorFilter } from '../ancestor-filter.ts'
import { useTreeData } from '../tree-data.ts'
import { formatNumber, plural, useTrees } from '../trees.ts'

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, error, reload } = useTreeData(() => treeId)

const { ancestors, isKept } = useAncestorFilter(() => treeId)
const sosaOf = (id: number) => ancestors.value?.numbers.get(id)

// Le filtre est dans l'adresse : il survit à un aller-retour vers une fiche.
const query = ref(String(route.query.q ?? ''))
const from = ref(views.get(treeId)?.from ?? 0)
const shown = ref(views.get(treeId)?.count ?? PAGE)
watch(query, (q) => {
  from.value = 0
  shown.value = PAGE
  return router.replace({ query: q.trim() ? { q } : {} })
})
watch([from, shown], () => views.set(treeId, { from: from.value, count: shown.value }))

const isFiltered = computed(() => query.value.trim() !== '')
const everyone = computed(() => (tree.value ? listByName(tree.value.searchIndex(), isKept.value) : []))
const found = computed(() => {
  if (!tree.value) return undefined
  if (!isFiltered.value) return { total: everyone.value.length, people: everyone.value.slice(from.value, from.value + shown.value) }
  const { results, total } = searchPeople(tree.value.searchIndex(), query.value, shown.value, isKept.value)
  return { total, people: results.map(({ person }) => person) }
})

const letters = computed(() => (!isFiltered.value && everyone.value.length >= MIN_FOR_LETTERS ? lettersOf(everyone.value) : []))
/** La liste repart de cette lettre : un grand arbre n'a pas à dessiner tout ce qui la précède. */
async function goTo(at: number) {
  from.value = at
  shown.value = PAGE
  await nextTick()
  window.scrollTo({ top: 0 })
}
const previousCount = computed(() => (isFiltered.value ? 0 : from.value))
function showPrevious() {
  const count = Math.min(PAGE, from.value)
  from.value -= count
  shown.value += count
}
/** Le filtre a pu raccourcir la liste. */
watch(everyone, (list) => {
  if (list.length > 0 && from.value >= list.length) from.value = 0
})

/** Les noms des quatre grands-parents, pour aller droit à une branche. */
const branchNames = computed(() => {
  const names = [4n, 5n, 6n, 7n].flatMap((sosa) => [...(ancestors.value?.numbers ?? [])].find(([, list]) => list.includes(sosa))?.[0] ?? [])
  return [...new Set(names.flatMap((id) => tree.value?.personOf.get(id)?.surname || []))]
})
const placeOf = (id: number) => {
  const one = tree.value?.personOf.get(id)
  const place = one?.birth?.place ?? one?.death?.place
  return place === undefined ? '' : communeOf(tree.value!.places[place] ?? '')
}

/** Quand le filtre change, l'écran visible se dessine d'abord et la suite juste après : la réponse est immédiate. */
const FIRST_SCREEN = 18
const isFirstDrawn = ref(false)
watch(isKept, () => {
  isFirstDrawn.value = true
  requestAnimationFrame(() => setTimeout(() => (isFirstDrawn.value = false)))
})

/** Un titre par lettre. Un filtre range par ressemblance, sans titre. */
const groups = computed(() => {
  const list: { letter: string; people: SearchablePerson[] }[] = []
  for (const person of found.value?.people.slice(0, isFirstDrawn.value ? FIRST_SCREEN : undefined) ?? []) {
    const letter = isFiltered.value ? '' : letterOf(person.surname)
    const last = list.at(-1)
    if (last?.letter === letter) last.people.push(person)
    else list.push({ letter, people: [person] })
  }
  return list
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-4 pt-5 pb-10 sm:py-8" :class="letters.length > 0 && 'max-sm:pr-10 sm:max-lg:pr-12 lg:max-xl:pr-14'">
    <div class="flex items-baseline justify-between gap-4">
      <h1 class="text-[1.625rem] leading-tight font-bold tracking-tight text-highlighted sm:text-3xl">Personnes</h1>
      <p v-if="found" class="text-sm text-muted tabular-nums" role="status">{{ plural(found.total, 'personne') }}</p>
    </div>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="found">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center">
        <UInput v-model="query" icon="i-lucide-search" size="xl" variant="soft" class="w-full lg:w-96" :ui="{ base: 'md:bg-default md:ring md:ring-accented' }" placeholder="Prénom ou nom" aria-label="Filtrer la liste" autocomplete="off">
          <template v-if="query" #trailing><UButton color="neutral" variant="link" icon="i-lucide-x" aria-label="Effacer le filtre" @click="query = ''" /></template>
        </UInput>
        <ul v-if="branchNames.length > 1" class="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 lg:mx-0 lg:px-0" aria-label="Noms des quatre branches">
          <li v-for="name in branchNames" :key="name">
            <UButton class="h-10 rounded-xl px-3.5 whitespace-nowrap" color="neutral" :variant="query === name ? 'solid' : 'outline'" :aria-pressed="query === name" @click="query = query === name ? '' : name">{{ name }}</UButton>
          </li>
        </ul>
      </div>
      <p v-if="found.total === 0" class="text-muted">Personne ne correspond à cette recherche.</p>
      <UButton v-if="previousCount > 0" block color="neutral" variant="subtle" size="lg" icon="i-lucide-arrow-up" @click="showPrevious">Afficher les précédentes ({{ formatNumber(previousCount) }})</UButton>
      <section v-for="(group, position) in groups" :key="position" :aria-label="group.letter ? (group.letter === '#' ? 'Sans nom de famille' : `Lettre ${group.letter}`) : undefined">
        <h2 v-if="group.letter" class="mb-1 text-sm font-semibold text-muted">{{ group.letter === '#' ? 'Sans nom de famille' : group.letter }}</h2>
        <ul class="page-card is-list grid gap-x-4 gap-y-0.5 max-md:-mx-2 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="person in group.people" :key="person.id"><PersonCard :tree-id="treeId" :person="person" :sosa="formatSosa(sosaOf(person.id))" :place="placeOf(person.id)" has-bold-surname /></li>
        </ul>
      </section>
      <div v-if="found.total > previousCount + found.people.length" class="text-center">
        <UButton color="neutral" variant="subtle" size="lg" @click="shown += PAGE">
          Afficher la suite ({{ formatNumber(previousCount + found.people.length) }} sur {{ formatNumber(found.total) }})
        </UButton>
      </div>
      <!-- L'alphabet, au bord de l'écran sous le pouce. -->
      <nav v-if="letters.length > 1" aria-label="Aller à une lettre" class="fixed top-1/2 right-0 z-5 flex max-h-[70dvh] -translate-y-1/2 flex-col overflow-y-auto overscroll-contain pr-[env(safe-area-inset-right)] lg:right-3">
        <button v-for="{ letter, at } in letters" :key="letter" type="button" class="min-h-5.5 w-9 flex-1 cursor-pointer text-xs font-semibold text-primary hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" :aria-label="letter === '#' ? 'Sans nom de famille' : `Aller à la lettre ${letter}`" @click="goTo(at)">{{ letter }}</button>
      </nav>
    </template>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">
      {{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}
    </p>
  </UContainer>
</template>
