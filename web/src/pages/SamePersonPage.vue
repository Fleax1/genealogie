<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { pairOf } from '../../../core/duplicates.ts'
import type { LinkState } from '../../../core/same-person.ts'
import { isOwner } from '../../../core/sharing.ts'
import { useAncestorFilter } from '../ancestor-filter.ts'
import ComparedPerson from '../components/ComparedPerson.vue'
import MissingTree from '../components/MissingTree.vue'
import OtherTree from '../components/OtherTree.vue'
import { lastRanks, useLinks, useMatches, type FoundMatches, type Match } from '../same-person.ts'
import { pinTree, useTreeData } from '../tree-data.ts'
import { useTrees } from '../trees.ts'

/** Personnes de cet arbre qui sont peut-être aussi dans un autre, une à la fois : les relier, dire que ce sont deux personnes, ou passer. */
const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const summaryOf = (id: number) => trees.value.find((one) => one.id === id)
pinTree(treeId)
const { tree, error: treeError, reload } = useTreeData(() => treeId)
const { links } = useLinks(() => treeId)
const found = shallowReactive(new Map<number, FoundMatches>())
const { others, all, split, isReady, setState, error, retry } = useMatches(() => treeId, () => tree.value, found)
const { ancestors, isOn } = useAncestorFilter(() => treeId)
const sosaOf = (id: number) => formatSosa(ancestors.value?.numbers.get(id))
const problem = computed(() => (tree.value ? (links.value ? undefined : error.value) : treeError.value))
const again = () => {
  void reload()
  void retry()
}
const keep = (id: number, matches: FoundMatches | undefined) => (matches ? found.set(id, matches) : found.delete(id))

const VIEWS = {
  open: { title: 'Même personne ?', heading: 'La même personne ?', none: 'Personne à relier' },
  same: { title: 'Fiches reliées', heading: 'La même personne', none: 'Aucune fiche reliée' },
  different: { title: 'Personnes différentes', heading: 'Deux personnes', none: 'Aucune paire écartée' },
}
type View = keyof typeof VIEWS
const ADDRESSES: Partial<Record<string, View>> = { reliees: 'same', differentes: 'different' }

// Le choix en cours est dans l'adresse : un aller-retour vers une fiche le retrouve. La page le garde pendant qu'elle change.
const query = computed<Record<string, unknown>>((previous) => (route.name === 'same-person' ? route.query : (previous ?? {})))
const view = computed((): View => ADDRESSES[String(query.value.vue)] ?? 'open')

/** Paire demandée depuis une fiche, même si rien ne la proposait. */
const asked = computed((): Match | undefined => {
  const [, a, b] = /^(\d+)-(\d+)$/.exec(String(query.value.paire)) ?? []
  if (!a || !b || !tree.value) return undefined
  const [personId, otherId] = tree.value.personOf.has(Number(a)) ? [Number(a), Number(b)] : [Number(b), Number(a)]
  const there = [...found].find(([, one]) => one.other.personOf.has(otherId))?.[0]
  if (there === undefined || !tree.value.personOf.has(personId)) return undefined
  return { key: String(query.value.paire), personIds: pairOf(personId, otherId), personId, other: { treeId: there, id: otherId }, isLikely: false, score: 0, reasons: [], gaps: [], parents: [] }
})
const listOf = (key: string | undefined) => (['open', 'same', 'different'] as const).find((one) => all.value?.[one].some((match) => match.key === key))
const list = computed((): Match[] => {
  const kept = split.value?.[view.value] ?? []
  const { key } = asked.value ?? {}
  if (!asked.value || !all.value || kept.some((one) => one.key === key)) return kept
  if (listOf(key) !== view.value && listOf(key)) return kept
  const known = all.value[view.value].find((one) => one.key === key)
  return known || view.value === 'open' ? [known ?? asked.value, ...kept] : kept
})
/** Quand une paire est réglée, la suivante prend sa place. */
const rankKey = computed(() => `${treeId}.${view.value}`)
const rank = computed(() => {
  const at = list.value.findIndex(({ key }) => key === query.value.paire)
  return at >= 0 ? at : Math.min(lastRanks.get(rankKey.value) ?? 0, list.value.length - 1)
})
watch(rank, (at) => {
  if (at >= 0) lastRanks.set(rankKey.value, at)
}, { immediate: true, flush: 'sync' })
const shown = computed(() => list.value[rank.value])
const sides = computed(() => {
  const one = shown.value
  const other = one && found.get(one.other.treeId)?.other
  const [mine, theirs] = one && other ? [tree.value?.personOf.get(one.personId), other.personOf.get(one.other.id)] : []
  if (!one || !other || !mine || !theirs) return undefined
  return [{ tree: tree.value!, person: mine, sosa: sosaOf(mine.id), origin: summary.value }, { tree: other, person: theirs, sosa: '', origin: summaryOf(other.treeId) }]
})

const go = (change: Record<string, string | undefined>) => router.replace({ query: { vue: query.value.vue as string | undefined, paire: undefined, ...change } })
// Une paire demandée alors qu'elle est déjà réglée s'ouvre dans sa liste. Une seule fois : ensuite, c'est l'utilisateur qui la règle.
const stopPlacing = watch([asked, all], () => {
  if (!asked.value || !all.value) return
  const place = listOf(asked.value.key)
  if (place && place !== view.value) void go({ vue: Object.keys(ADDRESSES).find((one) => ADDRESSES[one] === place), paire: asked.value.key })
  void nextTick(() => stopPlacing())
}, { immediate: true })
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
async function judge(state: LinkState | null) {
  const one = shown.value
  if (!one || isBusy.value) return
  isBusy.value = true
  // Une paire demandée depuis une fiche quitte l'adresse une fois réglée.
  if (await setState(one.personId, one.other, state)) await go({})
  isBusy.value = false
  focusShown()
}

function onKey(event: KeyboardEvent) {
  const from = event.target as HTMLElement | null
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || !shown.value) return
  if (from?.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="combobox"], [role="listbox"], [role="menu"]')) return
  const key = event.key.toLowerCase()
  if (key === 'arrowright') void move(1)
  else if (key === 'arrowleft') void move(-1)
  else if (key === 'm' && view.value !== 'same') void judge('same')
  else if (key === 'd') void judge(view.value === 'open' ? 'different' : null)
  else return
  event.preventDefault()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const NONE = {
  same: 'Les personnes que tu relies à un autre arbre se rangent ici.',
  different: 'Deux fiches que tu juges différentes se rangent ici.',
}
const none = computed(() => {
  if (view.value !== 'open') return NONE[view.value]
  if (isOn.value) return 'Aucun ancêtre direct ne semble être dans un autre arbre. Coupe le filtre pour voir tout l’arbre.'
  return 'Aucune autre personne ne semble être dans deux arbres. Si tu en connais une, ouvre sa fiche et choisis « Relier à un autre arbre… ».'
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex min-h-0 flex-1 flex-col gap-4 pt-3">
    <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
      <UButton v-if="view !== 'open'" color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour aux personnes à relier" @click="go({ vue: undefined })" />
      <UButton v-else color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour à l’arbre" :to="{ name: 'tree', params: { treeId } }" />
      <h1 class="font-semibold text-highlighted">{{ VIEWS[view].title }}</h1>
      <p v-if="shown" class="shrink-0 text-sm text-default tabular-nums" role="status">{{ rank + 1 }} sur {{ list.length }}</p>
      <div v-if="view === 'open' && split" class="ml-auto flex shrink-0 gap-1">
        <UButton v-if="split.same.length > 0" color="neutral" variant="ghost" icon="i-lucide-link-2" :aria-label="`Fiches reliées (${split.same.length})`" @click="go({ vue: 'reliees' })"><span class="max-sm:hidden">Reliées ({{ split.same.length }})</span></UButton>
        <UButton v-if="split.different.length > 0" color="neutral" variant="ghost" icon="i-lucide-users-round" :aria-label="`Personnes différentes (${split.different.length})`" @click="go({ vue: 'differentes' })"><span class="max-sm:hidden">Différentes ({{ split.different.length }})</span></UButton>
      </div>
    </div>

    <UAlert v-if="problem" class="shrink-0" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: again }]" />
    <template v-if="tree && links">
      <OtherTree v-for="one in others" :key="one.id" :tree="tree" :summary="one" :links="links" @found="keep(one.id, $event)" />
    </template>
    <p v-if="!isOwner(summary.access)" class="text-default">Seul le propriétaire de l’arbre relie ses fiches à celles d’un autre.</p>
    <p v-else-if="others.length === 0" class="text-default">Il faut un second arbre, avec au moins une personne, pour comparer.</p>
    <template v-else-if="shown && sides">
      <div class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-1">
        <article ref="card" class="max-w-4xl space-y-4 pb-4 outline-none" tabindex="-1" aria-label="Deux fiches à comparer">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 class="text-xl font-semibold text-balance text-highlighted sm:text-2xl">{{ VIEWS[view].heading }}</h2>
            <UBadge v-if="shown.reasons.length > 0" :color="shown.isLikely ? 'primary' : 'neutral'" variant="subtle">{{ shown.isLikely ? 'Probable' : 'Possible' }}</UBadge>
          </div>
          <div class="grid gap-3 sm:grid-cols-2 sm:gap-4">
            <ComparedPerson v-for="side in sides" :key="side.person.id" :tree="side.tree" :person="side.person" :sosa="side.sosa" :origin="side.origin" />
          </div>
          <ul v-if="shown.reasons.length + shown.gaps.length > 0" class="flex flex-wrap gap-2" aria-label="Ce qui les rapproche, et ce qui les sépare">
            <li v-for="reason in shown.reasons" :key="reason" class="flex items-center gap-1.5 rounded-md bg-elevated px-2.5 py-1 text-sm text-default"><UIcon name="i-lucide-check" class="size-4 shrink-0 text-primary" />{{ reason }}</li>
            <li v-for="gap in shown.gaps" :key="gap" class="flex items-center gap-1.5 rounded-md bg-warning/10 px-2.5 py-1 text-sm text-default"><UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0 text-warning" />{{ gap }}</li>
          </ul>
          <p v-if="view === 'open'" class="text-sm text-muted">Relier ne copie rien : chaque fiche garde ses données.</p>
        </article>
      </div>
      <!-- Les boutons ne changent pas de place d'une paire à l'autre. -->
      <footer class="flex shrink-0 flex-wrap items-center gap-2 border-t border-default py-3">
        <UButton v-if="view !== 'same'" size="lg" icon="i-lucide-link-2" class="justify-center max-sm:w-full" :loading="isBusy" @click="judge('same')">Même personne<UKbd class="max-lg:hidden pointer-coarse:hidden" aria-hidden="true">M</UKbd></UButton>
        <UButton v-if="view === 'same'" color="neutral" variant="subtle" size="lg" icon="i-lucide-unlink" class="justify-center max-sm:flex-1" :loading="isBusy" @click="judge(null)">Délier</UButton>
        <UButton v-else color="neutral" variant="subtle" size="lg" :icon="view === 'different' ? 'i-lucide-undo-2' : 'i-lucide-users-round'" class="justify-center max-sm:flex-1" :disabled="isBusy" @click="judge(view === 'open' ? 'different' : null)">{{ view === 'different' ? 'Comparer de nouveau' : 'Deux personnes' }}<UKbd class="max-lg:hidden pointer-coarse:hidden" aria-hidden="true">D</UKbd></UButton>
        <div class="flex gap-2 sm:ml-auto">
          <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-chevron-left" aria-label="Revenir au précédent" :disabled="list.length < 2" @click="move(-1)" />
          <UButton color="neutral" variant="ghost" size="lg" trailing-icon="i-lucide-chevron-right" :disabled="list.length < 2" @click="move(1)">Suivant</UButton>
        </div>
      </footer>
    </template>
    <div v-else-if="split && isReady && !shown" class="mt-6 space-y-4 rounded-xl bg-default p-8 text-center ring ring-default">
      <p class="text-lg font-semibold text-highlighted">{{ VIEWS[view].none }}</p>
      <p class="mx-auto max-w-prose text-muted">{{ none }}</p>
    </div>
    <p v-else-if="!problem" class="appear-late py-8 text-center text-muted" role="status">Comparaison de tes arbres…</p>
  </UContainer>
</template>
