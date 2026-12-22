<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { directAncestors } from '../../../core/ancestors.ts'
import { canEdit } from '../../../core/sharing.ts'
import { AGE_MEASURES, selectPeople, type AgeMeasure, type JobAxis } from '../../../core/statistics.ts'
import { useAncestorFilter } from '../ancestor-filter.ts'
import AgeCard from '../components/AgeCard.vue'
import ComparisonCard from '../components/ComparisonCard.vue'
import JobLineage from '../components/JobLineage.vue'
import MissingTree from '../components/MissingTree.vue'
import PeopleSlideover from '../components/PeopleSlideover.vue'
import SelectionFields from '../components/SelectionFields.vue'
import StatTile from '../components/StatTile.vue'
import StatView from '../components/StatView.vue'
import { today, useMissing } from '../missing.ts'
import { jobFigures, readList, THEME_VIEWS, WIDE_VIEWS, type ViewId } from '../stat-views.ts'
import { comparisonOf, factsIn, includesVague, settingsOf, siblingSelection, type ListKey, type PeopleList, type Source, type Theme } from '../statistics.ts'
import { usePlaces } from '../places.ts'
import { useTreeData } from '../tree-data.ts'
import { plural, useTrees } from '../trees.ts'

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, error, reload } = useTreeData(() => treeId)
const { statusesOf } = useMissing(() => treeId)
const { ancestors, isKept, isOn, settings: ancestorSettings } = useAncestorFilter(() => treeId)

const settings = settingsOf(treeId)
const set = (change: Partial<typeof settings.value>) => (settings.value = { ...settings.value, ...change })
const comparison = comparisonOf(treeId)
const compare = (change: Partial<typeof comparison.value>) => (comparison.value = { ...comparison.value, ...change })
const facts = computed(() => tree.value && factsIn(tree.value))
const axis = ref<JobAxis>('century')
const { placeOf, error: placesError, retry } = usePlaces(() => tree.value, () => settings.value.theme === 'places')

const themes: { value: Theme; label: string; icon: string }[] = [
  { value: 'jobs', label: 'Métiers', icon: 'i-lucide-hammer' }, { value: 'ages', label: 'Âges', icon: 'i-lucide-hourglass' }, { value: 'families', label: 'Familles', icon: 'i-lucide-baby' },
  { value: 'places', label: 'Lieux', icon: 'i-lucide-map-pin' }, { value: 'names', label: 'Noms', icon: 'i-lucide-signature' }, { value: 'calendar', label: 'Calendrier', icon: 'i-lucide-calendar-days' },
  { value: 'research', label: 'Recherche', icon: 'i-lucide-list-checks' },
]
const hasHidden = computed(() => tree.value?.people.some((person) => person.isHidden))

const first = computed((): Source | undefined => tree.value && facts.value && statusesOf.value && {
  tree: tree.value, selection: selectPeople(facts.value, settings.value, isKept.value), filter: settings.value, ancestors: ancestors.value, side: isOn.value ? ancestorSettings.value.side : undefined,
  isAncestorsOnly: isOn.value, statusesOf: statusesOf.value, today: today(), axis: axis.value, placeOf: placeOf.value,
})
/** Seconde sélection. Sans racine, seul « Tout l'arbre » a un sens. */
const second = computed((): Source | undefined => {
  if (!comparison.value.isOn || !first.value) return undefined
  const { scope } = comparison.value
  const own = { ...first.value, filter: comparison.value }
  const { facts: shared } = first.value.selection
  if (scope === 'same') return { ...own, selection: selectPeople(shared, comparison.value, isKept.value) }
  if (scope === 'all' || !ancestors.value) return { ...own, selection: selectPeople(shared, comparison.value), side: undefined, isAncestorsOnly: false }
  const side = scope === 'direct' ? undefined : scope
  const kept = directAncestors(ancestors.value, { side })
  return { ...own, selection: selectPeople(shared, comparison.value, (id) => kept.has(id)), side, isAncestorsOnly: true }
})
const sides = computed(() => [
  ...(first.value ? [{ letter: 'A', prefix: '', source: first.value }] : []), ...(second.value ? [{ letter: 'B', prefix: 'B~', source: second.value }] : []),
])

type Card = { key: string; isWide: boolean } & ({ view: ViewId } | { measure: AgeMeasure })
const cards = computed((): Card[] => settings.value.theme === 'ages'
  ? AGE_MEASURES.map((measure) => ({ key: measure, isWide: false, measure }))
  : THEME_VIEWS[settings.value.theme].map((view) => ({ key: view, isWide: WIDE_VIEWS.includes(view), view })))
const tiles = computed(() => (settings.value.theme === 'jobs' && first.value && !second.value ? jobFigures(first.value) : []))

const LONGEVITY = 'Les ancêtres directs ont tous vécu assez longtemps pour avoir des enfants : cet âge est plus élevé que celui de leurs frères et sœurs.'
const siblingsFor = (measure: AgeMeasure, source: Source) => (measure === 'death' && source.isAncestorsOnly ? siblingSelection(source) : undefined)

/** La liste est dans l'adresse. Le bouton « Précédent » la ferme, et revenir d'une fiche la rouvre. */
const listKey = computed(() => (route.name === 'statistics' && typeof route.query.liste === 'string' ? route.query.liste : undefined))
const open = (prefix: string, key: ListKey) => router.push({ query: { liste: prefix + key.join('|') } })
/** Garde la dernière liste pendant que le panneau se ferme. */
const list = computed<PeopleList | undefined>((previous) => {
  const key = listKey.value
  if (key === undefined) return previous
  const side = sides.value.find(({ prefix }) => prefix !== '' && key.startsWith(prefix)) ?? (key.startsWith('B~') ? undefined : sides.value[0])
  return side && readList(key.slice(side.prefix.length), side.source)
})
const close = () => router.replace({ query: {} })
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-5 py-6 sm:py-8">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Statistiques</h1>
      <div class="-mx-4 flex gap-1 overflow-x-auto px-4 max-lg:w-screen sm:mx-0 sm:px-0 lg:rounded-lg lg:bg-elevated/60 lg:p-1" role="group" aria-label="Thème">
        <UButton
          v-for="{ value, label, icon } in themes" :key="value" class="shrink-0" :color="settings.theme === value ? 'primary' : 'neutral'" :variant="settings.theme === value ? 'subtle' : 'ghost'" :icon="icon"
          :aria-pressed="settings.theme === value" @click="set({ theme: value })"
        >
          {{ label }}
        </UButton>
      </div>
    </div>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="tree && facts && first">
      <div class="space-y-2">
        <div class="flex flex-wrap items-center gap-2" role="group" :aria-label="second ? 'Sélection A' : 'Sélection'">
          <UBadge v-if="second" size="lg" variant="solid">A</UBadge>
          <SelectionFields :facts="facts" :filter="settings" @change="set" />
          <UButton v-if="!second" color="neutral" variant="outline" icon="i-lucide-columns-2" @click="compare({ isOn: true })">Comparer</UButton>
          <USwitch v-if="settings.theme === 'ages'" v-model="includesVague" class="sm:ml-auto" label="Compter les dates imprécises" />
        </div>
        <div v-if="second" class="flex flex-wrap items-center gap-2" role="group" aria-label="Sélection B">
          <UBadge size="lg" color="neutral" variant="solid">B</UBadge>
          <SelectionFields :facts="facts" :filter="comparison" :scope="comparison.scope" :has-root="ancestors !== undefined" @change="compare" />
          <UButton color="neutral" variant="ghost" icon="i-lucide-x" @click="compare({ isOn: false })">Arrêter la comparaison</UButton>
        </div>
        <p class="text-sm text-muted">
          <template v-if="second">A : </template><span role="status">{{ plural(first.selection.people.length, 'personne') }}</span><template v-if="second">, B : <span role="status">{{ plural(second.selection.people.length, 'personne') }}</span></template>.
          Touche un nombre ou une barre pour voir les personnes.<template v-if="hasHidden"> Les personnes vivantes masquées ne sont pas comptées.</template>
        </p>
      </div>

      <UAlert
        v-if="settings.theme === 'places' && placesError" color="error" variant="subtle" icon="i-lucide-triangle-alert" description="La liste des communes n’a pas pu être lue : les distances en kilomètres manquent."
        :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: retry }]"
      />
      <ComparisonCard v-if="second" :theme="settings.theme" :first="first" :second="second" />
      <div v-if="tiles.length > 0" class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatTile v-for="{ label, value, detail, cell } in tiles" :key="label" :label="label" :value="value" :detail="detail" :is-link="Boolean(cell?.count)" @open="open('', ['figure', cell!.key])" />
      </div>
      <div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <template v-for="card in cards" :key="card.key">
          <div v-for="{ letter, prefix, source } in sides" :key="letter" class="min-w-0" :class="card.isWide && !second && 'lg:col-span-2'" :role="second ? 'group' : undefined" :aria-label="second ? `Sélection ${letter}` : undefined">
            <UBadge v-if="second" class="mb-1.5" :color="letter === 'A' ? 'primary' : 'neutral'" variant="solid">{{ letter }}</UBadge>
            <AgeCard
              v-if="'measure' in card" :measure="card.measure" :selection="source.selection" :includes-vague="includesVague" :note="card.measure === 'death' && source.isAncestorsOnly ? LONGEVITY : undefined"
              :siblings="siblingsFor(card.measure, source)" @open="open(prefix, $event)"
            />
            <StatView v-else :id="card.view" :source="source" @open="open(prefix, $event)" @choose="axis = $event as JobAxis" />
          </div>
        </template>
        <template v-if="settings.theme === 'jobs'">
          <JobLineage v-if="summary.root" :tree="tree" :root-id="summary.root.id" />
          <p v-else-if="canEdit(summary.access)" class="rounded-xl bg-default p-5 text-sm text-muted ring ring-default">Choisis un individu racine, dans l’onglet Accueil, pour suivre les métiers le long de sa lignée.</p>
        </template>
      </div>
      <PeopleSlideover :open="listKey !== undefined" :tree="tree" :list="list" :sosa-of="(id) => ancestors?.numbers.get(id)" @update:open="!$event && close()" />
    </template>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>
  </UContainer>
</template>
