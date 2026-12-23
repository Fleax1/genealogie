<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { orderPair } from '../../../core/duplicates.ts'
import { useAncestorFilter } from '../ancestor-filter.ts'
import ComparedPerson from '../components/ComparedPerson.vue'
import MissingTree from '../components/MissingTree.vue'
import { lastRanks, useDuplicates } from '../duplicates.ts'
import { useTreeData } from '../tree-data.ts'
import { useTrees } from '../trees.ts'

/** Doublons probables d'un arbre, un à la fois : les comparer pour les réunir, dire que ce sont deux personnes, ou passer. */
const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { error: treeError, reload } = useTreeData(() => treeId)
const { tree, isAllowed, split, all, error, retry, setDistinct } = useDuplicates(() => treeId)
const { ancestors, isOn } = useAncestorFilter(() => treeId)
const sosaOf = (id: number) => formatSosa(ancestors.value?.numbers.get(id))
const problem = computed(() => (tree.value ? error.value : treeError.value))
const again = () => {
  void reload()
  void retry()
}

// Le choix en cours est dans l'adresse : un aller-retour vers une fiche le retrouve. La page le garde pendant qu'elle change.
const query = computed<Record<string, unknown>>((previous) => (route.name === 'duplicates' ? route.query : (previous ?? {})))
const view = computed(() => (query.value.vue === 'differents' ? 'distinct' : 'open'))
const list = computed(() => {
  const kept = split.value?.[view.value] ?? []
  if (kept.some(({ key }) => key === query.value.paire)) return kept
  // Ouverte depuis une fiche hors du filtre : elle est montrée quand même.
  const asked = all.value?.[view.value].find(({ key }) => key === query.value.paire)
  return asked ? [asked, ...kept] : kept
})
/** Quand un doublon est réglé, le suivant prend sa place, même après l'écran de fusion. */
const rankKey = computed(() => `${treeId}.${view.value}`)
const rank = computed(() => {
  const at = list.value.findIndex(({ key }) => key === query.value.paire)
  return at >= 0 ? at : Math.min(lastRanks.get(rankKey.value) ?? 0, list.value.length - 1)
})
watch(rank, (at) => {
  if (at >= 0) lastRanks.set(rankKey.value, at)
}, { immediate: true, flush: 'sync' })
const shown = computed(() => list.value[rank.value])
const people = computed(() => shown.value?.personIds.flatMap((id) => tree.value?.personOf.get(id) ?? []) ?? [])

const go = (change: Record<string, string | undefined>) => router.replace({ query: { vue: query.value.vue as string | undefined, paire: undefined, ...change } })
const card = useTemplateRef('card')
/** Le clavier et la lecture à voix haute suivent la paire affichée. */
const focusShown = () => void nextTick(() => card.value?.focus({ preventScroll: true }))
async function move(step: 1 | -1) {
  const { length } = list.value
  if (length < 2) return
  await go({ paire: list.value[(rank.value + step + length) % length]!.key })
  focusShown()
}

const isBusy = ref(false)
async function judge() {
  const one = shown.value
  if (!one || isBusy.value) return
  isBusy.value = true
  await setDistinct(one.personIds, view.value === 'open')
  isBusy.value = false
  focusShown()
}
async function compare() {
  if (!shown.value || !tree.value) return
  const [keptId, otherId] = orderPair(tree.value, shown.value.personIds, summary.value?.root?.id)
  // Le retour du navigateur revient sur cette paire.
  await go({ paire: shown.value.key })
  await router.push({ name: 'merge', params: { treeId, keptId, otherId } })
}

function onKey(event: KeyboardEvent) {
  const from = event.target as HTMLElement | null
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || !shown.value) return
  if (from?.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="combobox"], [role="listbox"], [role="menu"]')) return
  if (event.key === 'ArrowRight') void move(1)
  else if (event.key === 'ArrowLeft') void move(-1)
  else if (event.key.toLowerCase() === 'd') void judge()
  else return
  event.preventDefault()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex min-h-0 flex-1 flex-col gap-4 pt-3">
    <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
      <UButton v-if="view === 'distinct'" color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour aux doublons" @click="go({ vue: undefined })" />
      <UButton v-else color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour à l’arbre" :to="{ name: 'tree', params: { treeId } }" />
      <h1 class="font-semibold text-highlighted">{{ view === 'distinct' ? 'Personnes différentes' : 'Doublons' }}</h1>
      <p v-if="shown" class="shrink-0 text-sm text-default tabular-nums" role="status">{{ rank + 1 }} sur {{ list.length }}</p>
      <UButton v-if="view === 'open' && split && split.distinct.length > 0" class="ml-auto shrink-0" color="neutral" variant="ghost" icon="i-lucide-users-round" :aria-label="`Personnes différentes (${split.distinct.length})`" @click="go({ vue: 'differents' })"><span class="max-sm:hidden">Personnes différentes ({{ split.distinct.length }})</span></UButton>
    </div>

    <UAlert v-if="problem" class="shrink-0" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: again }]" />
    <p v-if="!isAllowed" class="text-default">Seules les personnes qui peuvent modifier les fiches voient les doublons.</p>
    <template v-else-if="tree && shown">
      <div class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-1">
        <article ref="card" class="max-w-4xl space-y-4 pb-4 outline-none" tabindex="-1" aria-label="Deux fiches à comparer">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 class="text-xl font-semibold text-balance text-highlighted sm:text-2xl">La même personne ?</h2>
            <UBadge :color="shown.isLikely ? 'primary' : 'neutral'" variant="subtle">{{ shown.isLikely ? 'Probable' : 'Possible' }}</UBadge>
          </div>
          <div class="grid gap-3 sm:grid-cols-2 sm:gap-4">
            <ComparedPerson v-for="person in people" :key="person.id" :tree="tree" :person="person" :sosa="sosaOf(person.id)" />
          </div>
          <ul class="flex flex-wrap gap-2" aria-label="Ce qui les rapproche, et ce qui les sépare">
            <li v-for="reason in shown.reasons" :key="reason" class="flex items-center gap-1.5 rounded-md bg-elevated px-2.5 py-1 text-sm text-default"><UIcon name="i-lucide-check" class="size-4 shrink-0 text-primary" />{{ reason }}</li>
            <li v-for="gap in shown.gaps" :key="gap" class="flex items-center gap-1.5 rounded-md bg-warning/10 px-2.5 py-1 text-sm text-default"><UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-warning" />{{ gap }}</li>
          </ul>
        </article>
      </div>
      <!-- Les boutons ne changent pas de place d'une paire à l'autre. -->
      <footer class="flex shrink-0 flex-wrap items-center gap-2 border-t border-default py-3">
        <UButton size="lg" icon="i-lucide-merge" class="justify-center max-sm:order-first max-sm:w-full" :disabled="isBusy" @click="compare">Comparer et fusionner</UButton>
        <UButton color="neutral" variant="subtle" size="lg" :icon="view === 'distinct' ? 'i-lucide-undo-2' : 'i-lucide-users-round'" class="justify-center max-sm:flex-1" :loading="isBusy" @click="judge">{{ view === 'distinct' ? 'Comparer de nouveau' : 'Deux personnes' }}<UKbd class="max-lg:hidden pointer-coarse:hidden" aria-hidden="true">D</UKbd></UButton>
        <div class="flex gap-2 sm:ml-auto">
          <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-chevron-left" aria-label="Revenir au précédent" :disabled="list.length < 2" @click="move(-1)" />
          <UButton color="neutral" variant="ghost" size="lg" trailing-icon="i-lucide-chevron-right" :disabled="list.length < 2" @click="move(1)">Suivant</UButton>
        </div>
      </footer>
    </template>
    <div v-else-if="split" class="mt-6 space-y-4 rounded-xl bg-default p-8 text-center ring ring-default">
      <p class="text-lg font-semibold text-highlighted">{{ view === 'distinct' ? 'Aucune paire écartée' : 'Aucun doublon' }}</p>
      <p class="mx-auto max-w-prose text-muted">{{ view === 'distinct' ? 'Deux fiches que tu juges différentes se rangent ici.' : isOn ? 'Aucun ancêtre direct ne semble être là deux fois. Coupe le filtre pour voir tout l’arbre.' : 'Aucune fiche ne semble être là deux fois. Si tu en connais une, ouvre-la et choisis « Fusionner avec… ».' }}</p>
    </div>
    <p v-else-if="!problem" class="appear-late py-8 text-center text-muted" role="status">{{ summary.import ? 'Recherche des doublons…' : 'Cet arbre est vide.' }}</p>
  </UContainer>
</template>
