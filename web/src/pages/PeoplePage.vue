<script lang="ts">
const PAGE = 120
/** Nombre de personnes affichées, par arbre : revenir d'une fiche retrouve la liste comme elle était. */
const shownCounts = new Map<number, number>()
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { listByName, searchPeople, type SearchablePerson } from '../../../core/search.ts'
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
const shown = ref(shownCounts.get(treeId) ?? PAGE)
watch(query, (q) => {
  shown.value = PAGE
  return router.replace({ query: q.trim() ? { q } : {} })
})
watch(shown, (count) => shownCounts.set(treeId, count))

const isFiltered = computed(() => query.value.trim() !== '')
const everyone = computed(() => (tree.value ? listByName(tree.value.searchIndex(), isKept.value) : []))
const found = computed(() => {
  if (!tree.value) return undefined
  if (!isFiltered.value) return { total: everyone.value.length, people: everyone.value.slice(0, shown.value) }
  const { results, total } = searchPeople(tree.value.searchIndex(), query.value, shown.value, isKept.value)
  return { total, people: results.map(({ person }) => person) }
})

/** Quand le filtre change, l'écran visible se dessine d'abord et la suite juste après : la réponse est immédiate. */
const FIRST_SCREEN = 18
const isFirstDrawn = ref(false)
watch(isKept, () => {
  isFirstDrawn.value = true
  requestAnimationFrame(() => setTimeout(() => (isFirstDrawn.value = false)))
})

/** Un titre par nom de famille. Un filtre range par ressemblance, sans titre. */
const groups = computed(() => {
  const list: { surname: string; people: SearchablePerson[] }[] = []
  for (const person of found.value?.people.slice(0, isFirstDrawn.value ? FIRST_SCREEN : undefined) ?? []) {
    const surname = isFiltered.value ? '' : person.surname || 'Sans nom de famille'
    const last = list.at(-1)
    if (last?.surname === surname) last.people.push(person)
    else list.push({ surname, people: [person] })
  }
  return list
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <div>
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Personnes</h1>
      <p class="mt-1 text-muted">Clique sur une personne pour ouvrir sa fiche.</p>
    </div>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="found">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <UInput v-model="query" icon="i-lucide-search" size="lg" class="w-full sm:w-96" placeholder="Prénom ou nom" aria-label="Filtrer la liste" autocomplete="off" />
        <p class="text-sm text-muted" role="status">{{ plural(found.total, 'personne') }}</p>
      </div>
      <p v-if="found.total === 0" class="text-muted">Personne ne correspond à cette recherche.</p>
      <section v-for="(group, position) in groups" :key="position">
        <h2 v-if="group.surname" class="mb-2 text-sm font-semibold text-highlighted">{{ group.surname }}</h2>
        <ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="person in group.people" :key="person.id"><PersonCard :tree-id="treeId" :person="person" :sosa="formatSosa(sosaOf(person.id))" /></li>
        </ul>
      </section>
      <div v-if="found.total > found.people.length" class="text-center">
        <UButton color="neutral" variant="subtle" size="lg" @click="shown += PAGE">
          Afficher la suite ({{ formatNumber(found.people.length) }} sur {{ formatNumber(found.total) }})
        </UButton>
      </div>
    </template>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">
      {{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}
    </p>
  </UContainer>
</template>
