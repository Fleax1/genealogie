<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { canEdit, isOwner } from '../../../core/sharing/sharing.ts'
import { AGE_MEASURES, selectPeople, type AgeMeasure, type JobAxis } from '../../../core/statistics/statistics.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import AgeCard from '../components/statistics/AgeCard.vue'
import FoundActsCard from '../components/statistics/FoundActsCard.vue'
import ComparisonCard from '../components/statistics/ComparisonCard.vue'
import JobLineage from '../components/statistics/JobLineage.vue'
import MissingTree from '../components/research/MissingTree.vue'
import PeopleSlideover from '../components/person/PeopleSlideover.vue'
import SelectionFields from '../components/statistics/SelectionFields.vue'
import StatTile from '../components/statistics/StatTile.vue'
import StatView from '../components/statistics/StatView.vue'
import { today, useMissing } from '../data/missing.ts'
import { jobFigures, readList, THEME_VIEWS, WIDE_VIEWS, type ViewId } from '../../../core/statistics/stat-views.ts'
import { LONGEVITY, secondSource, siblingSelection, THEME_LABELS, THEMES, type ListKey, type PeopleList, type Source, type Theme } from '../../../core/statistics/stat-source.ts'
import { comparisonOf, factsIn, includesVague, jobAxis as axis, settingsOf } from '../data/statistics.ts'
import { usePlaces } from '../data/places.ts'
import { useTreeData } from '../data/tree-data.ts'
import { plural, summaryOf } from '../data/trees.ts'

const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, error, reload } = useTreeData(() => treeId)
const { statusesOf } = useMissing(() => treeId)
const { ancestors, isKept, isOn, settings: ancestorSettings } = useAncestorFilter(() => treeId)

const settings = settingsOf(treeId)
const set = (change: Partial<typeof settings.value>) => (settings.value = { ...settings.value, ...change })
const comparison = comparisonOf(treeId)
const compare = (change: Partial<typeof comparison.value>) => (comparison.value = { ...comparison.value, ...change })
const facts = computed(() => tree.value && factsIn(tree.value))
const { placeOf, error: placesError, retry } = usePlaces(() => tree.value, () => settings.value.theme === 'places')

const ICONS: Record<Theme, string> = {
  jobs: 'i-lucide-hammer', ages: 'i-lucide-hourglass', families: 'i-lucide-baby', places: 'i-lucide-map-pin', names: 'i-lucide-signature', calendar: 'i-lucide-calendar-days', research: 'i-lucide-list-checks',
}
const themes = THEMES.map((value) => ({ value, label: THEME_LABELS[value], icon: ICONS[value] }))
const hasHidden = computed(() => tree.value?.people.some((person) => person.isHidden))

const first = computed((): Source | undefined => tree.value && facts.value && statusesOf.value && {
  tree: tree.value, selection: selectPeople(facts.value, settings.value, isKept.value), filter: settings.value, ancestors: ancestors.value, side: isOn.value ? ancestorSettings.value.side : undefined,
  isAncestorsOnly: isOn.value, statusesOf: statusesOf.value, today: today(), axis: axis.value, includesVague: includesVague.value, placeOf: placeOf.value,
})
const second = computed((): Source | undefined => {
  if (!comparison.value.isOn || !first.value) return undefined
  return secondSource(first.value, comparison.value)
})
const sides = computed(() => [
  ...(first.value ? [{ letter: 'A', prefix: '', source: first.value }] : []), ...(second.value ? [{ letter: 'B', prefix: 'B~', source: second.value }] : []),
])

type Card = { key: string; isWide: boolean } & ({ view: ViewId } | { measure: AgeMeasure })
const cards = computed((): Card[] => settings.value.theme === 'ages'
  ? AGE_MEASURES.map((measure) => ({ key: measure, isWide: false, measure }))
  : THEME_VIEWS[settings.value.theme].map((view) => ({ key: view, isWide: WIDE_VIEWS.includes(view), view })))
const tiles = computed(() => (settings.value.theme === 'jobs' && first.value && !second.value ? jobFigures(first.value) : []))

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
      <div class="flex items-center gap-3">
        <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Statistiques</h1>
        <UButton v-if="summary.access.canDownload && summary.import" class="max-lg:ml-auto" color="neutral" variant="subtle" icon="i-lucide-printer" :to="{ name: 'print', params: { treeId }, query: { document: 'statistiques', themes: settings.theme } }">Imprimer</UButton>
      </div>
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
        <FoundActsCard v-if="settings.theme === 'research' && isOwner(summary.access)" :tree-id="treeId" />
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
