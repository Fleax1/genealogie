<script lang="ts">
/** Période choisie, par arbre : revenir d'une fiche la retrouve. */
const lastYears = new Map<number, [number, number]>()
</script>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_NAME } from '../../../core/app.ts'
import type { Branch } from '../../../core/tree/ancestors.ts'
import { distanceKm, isApproximate, type Position } from '../../../core/places/gazetteer.ts'
import { byDate, filterEvents, lifePath, MAP_KINDS, mapEvents, spotKey, spotsOf, yearsOf, type MapKind } from '../../../core/places/map-events.ts'
import { ancestorMoves, curveBetween, type HomeSource } from '../../../core/places/map-moves.ts'
import { displayName, ofPerson } from '../../../core/text/names.ts'
import { canEdit } from '../../../core/sharing/sharing.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { themeColor, type AtlasDot, type AtlasLine, type AtlasSpot } from '../ui/atlas.ts'
import { useBranchColors } from '../ui/branch-colors.ts'
import AtlasMap from '../components/map/AtlasMap.vue'
import BranchLegend from '../components/drawing/BranchLegend.vue'
import MapEventItem from '../components/map/MapEventItem.vue'
import MapPlayer from '../components/map/MapPlayer.vue'
import MissingTree from '../components/research/MissingTree.vue'
import PersonLink from '../components/person/PersonLink.vue'
import PlacePlacer from '../components/map/PlacePlacer.vue'
import PlacesSlideover from '../components/map/PlacesSlideover.vue'
import { useJourney } from '../ui/journey.ts'
import { baseLabels, doubtOf, formatKm, KIND_LOOKS, shownKinds } from '../ui/map.ts'
import { usePlaces } from '../data/places.ts'
import { useTreeData } from '../data/tree-data.ts'
import { formatNumber, plural, summaryOf } from '../data/trees.ts'

const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, error, reload } = useTreeData(() => treeId)
const { ancestors, isKept, isOn, settings } = useAncestorFilter(() => treeId)
const { isOn: hasColors, isShown } = useBranchColors()
const { placeOf, gazetteer, error: placesError, retry } = usePlaces(() => tree.value)
const mayPlace = computed(() => summary.value !== undefined && canEdit(summary.value.access))
const map = useTemplateRef('map')

/** L'écran est dans l'adresse : revenir d'une fiche le retrouve. Il garde son contenu pendant que la page change. */
interface Screen { mode: 'events' | 'moves' | 'person'; personId?: number; spot?: string }
const screen = computed<Screen>((previous) => {
  if (route.name !== 'map') return previous ?? { mode: 'events' }
  const { vue, personne, lieu } = route.query
  const personId = Number(personne)
  return {
    mode: personId > 0 ? 'person' : vue === 'deplacements' ? 'moves' : 'events', ...(personId > 0 && { personId }), ...(typeof lieu === 'string' && { spot: lieu }),
  }
})
const setQuery = (change: Record<string, string | undefined>) => router.replace({ query: { ...route.query, ...change } })
const setMode = (mode: 'events' | 'moves') => router.replace({ query: mode === 'moves' ? { vue: 'deplacements' } : {} })

// Événements

const events = computed(() => (tree.value ? mapEvents(tree.value, isKept.value) : []))
const range = computed(() => yearsOf(events.value))
const years = ref<[number, number] | undefined>(lastYears.get(treeId))
watch(years, (value) => (value ? lastYears.set(treeId, value) : lastYears.delete(treeId)))
/** Période réduite. undefined quand elle couvre tout : les événements sans date restent alors visibles. */
const period = computed((): [number, number] | undefined => {
  if (!years.value || !range.value) return undefined
  const [first, last] = [Math.max(years.value[0], range.value[0]), Math.min(years.value[1], range.value[1])]
  return first > last || (first === range.value[0] && last === range.value[1]) ? undefined : [first, last]
})
const slider = computed({ get: () => period.value ?? range.value ?? [0, 1], set: ([first, last]: number[]) => (years.value = [first!, last!]) })
const filtered = computed(() => filterEvents(events.value, { kinds: shownKinds.value, years: period.value }))
const placed = computed(() => (placeOf.value ? spotsOf(filtered.value.shown, placeOf.value) : { spots: [], unplaced: [] }))
const kindCounts = computed(() => {
  const counts = new Map<MapKind, number>()
  for (const { kind } of filterEvents(events.value, { kinds: MAP_KINDS, years: period.value }).shown) counts.set(kind, (counts.get(kind) ?? 0) + 1)
  return counts
})
function toggleKind(kind: MapKind) {
  const others = shownKinds.value.filter((one) => one !== kind)
  // Le dernier ne s'éteint pas : la carte serait vide sans raison.
  if (others.length < shownKinds.value.length) shownKinds.value = others.length > 0 ? others : [...MAP_KINDS]
  else shownKinds.value = MAP_KINDS.filter((one) => one === kind || shownKinds.value.includes(one))
}
const unplacedCount = computed(() => (placeOf.value ? new Set(events.value.filter(({ place }) => !placeOf.value!(place)).map(({ place }) => place)).size : 0))

// Déplacements

const colorOf = (branch: Branch | undefined) => themeColor(hasColors.value && branch ? `--branch-${branch}` : hasColors.value ? '--ui-text-dimmed' : '--ui-primary')
const player = useJourney(() => (tree.value && ancestors.value && placeOf.value && screen.value.mode === 'moves'
  ? { tree: tree.value, ancestors: ancestors.value, journey: journey.value!, colorOf, isShown: (branch) => !hasColors.value || isShown(branch) }
  : undefined))
const journey = computed(() => (tree.value && ancestors.value && placeOf.value ? ancestorMoves(tree.value, ancestors.value, placeOf.value, isOn.value ? settings.value : {}) : undefined))
const VIA: Record<HomeSource, string> = { birth: 'naissance', marriage: 'mariage, faute de naissance située', death: 'décès, faute de naissance située' }
/** Liste ouverte depuis le lecteur : la génération montrée, ou tout le monde. */
const EVERYONE = 'tous'
const chosenStop = computed(() => {
  const { mode, spot } = screen.value
  if (mode !== 'moves' || !spot) return undefined
  const isGeneration = spot === EVERYONE && !player.isWhole.value
  const homes = isGeneration ? (journey.value?.homes.get(player.generation.value) ?? [])
    : spot === EVERYONE ? [...player.stops.value.values()].flatMap((stop) => [...stop.homes.values()]) : [...(player.stops.value.get(spot)?.homes.values() ?? [])]
  if (homes.length === 0) return undefined
  const moveOf = new Map(player.moves.value.map((move) => [move.from.id, move]))
  return {
    name: isGeneration ? `Génération ${player.generation.value}` : spot === EVERYONE ? 'Toutes les générations' : homes[0]!.located.name,
    people: homes.map((home) => ({ home, move: moveOf.get(home.id) })),
  }
})

// Parcours d'une personne

const person = computed(() => (screen.value.personId === undefined ? undefined : tree.value?.personOf.get(screen.value.personId)))
const path = computed(() => {
  if (!person.value || !tree.value || !placeOf.value) return []
  let number = 0
  return lifePath(tree.value, person.value.id).map((event) => {
    const located = placeOf.value!(event.place)
    return { event, located, number: located ? ++number : undefined }
  })
})
const stages = computed(() => path.value.flatMap(({ located, number }) => (located ? [{ located, number: number! }] : [])))
/** Distance parcourue, si chaque étape est sûre. */
const pathKm = computed(() => {
  const list = stages.value.map(({ located }) => located)
  if (list.length < 2 || list.some(isApproximate)) return undefined
  return list.slice(1).reduce((sum, { at }, rank) => sum + distanceKm(list[rank]!.at, at), 0)
})
const pathLines = computed((): AtlasLine[] => stages.value.slice(1).flatMap(({ located }, rank) => {
  const { located: before } = stages.value[rank]!
  if (spotKey(before) === spotKey(located)) return []
  return [{ points: curveBetween(before.at, located.at), color: themeColor('--ui-primary'), width: 3, opacity: 0.85, isDashed: isApproximate(before) || isApproximate(located) }]
}))
const pathDots = computed((): AtlasDot[] => {
  const found = new Map<string, { at: Position; name: string; numbers: number[] }>()
  for (const { located, number } of stages.value) {
    const key = spotKey(located)
    const stop = found.get(key) ?? { at: located.at, name: located.name.split(',')[0]!, numbers: [] }
    stop.numbers.push(number)
    found.set(key, stop)
  }
  return [...found].map(([key, { at, name, numbers }]) => {
    const label = numbers.length > 3 ? `${numbers.slice(0, 2).join(', ')}…` : numbers.join(', ')
    return { key, at, name, label, size: 11 + 2.2 * (label.length - 1), color: themeColor('--branch-father-father'), opacity: 1 }
  })
})

// Ce que la carte dessine

const spots = computed((): AtlasSpot[] => (screen.value.mode === 'events'
  ? placed.value.spots.map(({ key, at, name, events: own, isApproximate: isRough }) => ({ key, at, count: own.length, label: name.split(',')[0]!, isApproximate: isRough, isChosen: key === screen.value.spot }))
  : []))
const lines = computed(() => (screen.value.mode === 'moves' ? player.lines.value : screen.value.mode === 'person' ? pathLines.value : []))
const dots = computed(() => (screen.value.mode === 'moves' ? player.dots.value : screen.value.mode === 'person' ? pathDots.value : []))
/** Cadre stable : un filtre ou l'animation ne déplacent pas la carte sous le doigt. */
const allSpots = computed(() => (placeOf.value ? spotsOf(events.value, placeOf.value).spots : []))
const whole = computed((): Position[] => {
  if (screen.value.mode === 'person') return stages.value.map(({ located }) => located.at)
  if (screen.value.mode === 'moves') return [...(journey.value?.homes.values() ?? [])].flat().map(({ located }) => located.at)
  return allSpots.value.map(({ at }) => at)
})
/** Un « Afrique » isolé ne doit pas réduire tout l'arbre à un point dès l'ouverture. */
const extent = computed((): Position[] => {
  const sure = screen.value.mode === 'events' ? allSpots.value.filter((spot) => !spot.isApproximate).map(({ at }) => at) : []
  return sure.length > 0 ? sure : whole.value
})
const MAX_DETAILED = 6
const detailed = computed(() => {
  if (!placeOf.value) return []
  const counts = new Map<string, number>()
  for (const { place } of events.value) {
    const country = placeOf.value(place)?.country
    if (country) counts.set(country, (counts.get(country) ?? 0) + 1)
  }
  return [...counts].sort(([, a], [, b]) => b - a).slice(0, MAX_DETAILED).map(([country]) => country)
})
/** Un point de l'arbre écrit déjà son nom : celui du fond ne passe pas dessous. */
const labels = computed(() => {
  if (!gazetteer.value || !placeOf.value) return []
  const own = new Set(allSpots.value.map(({ at }) => spotKey({ at })))
  return baseLabels(gazetteer.value, detailed.value).filter(({ at }) => !own.has(spotKey({ at })))
})
const name = computed(() => [treeId, screen.value.mode, screen.value.personId ?? ''].join('.'))

// Lieu choisi, et lieu à placer

const PAGE = 40
const shownEvents = ref(PAGE)
const chosen = computed(() => (screen.value.mode === 'events' && screen.value.spot ? placed.value.spots.find(({ key }) => key === screen.value.spot) : undefined))
const chosenEvents = computed(() => chosen.value?.events.toSorted(byDate) ?? [])
const doubt = computed(() => {
  const located = chosen.value && placeOf.value?.(chosen.value.places[0]!)
  return located && doubtOf(located)
})
watch(() => screen.value.spot, () => (shownEvents.value = PAGE))
const isListing = ref(false)
const placing = ref<number>()
const draft = ref<Position>()

function choose(key: string | undefined, at: Position) {
  if (placing.value !== undefined) draft.value = at
  else if (screen.value.mode !== 'person') void setQuery({ lieu: key })
}
function showPlace(place: number) {
  const located = placeOf.value?.(place)
  if (!located) return
  isListing.value = false
  const spot = allSpots.value.find(({ places }) => places.includes(place))
  void router.replace({ query: { lieu: spot?.key } })
  map.value?.flyTo(located.at, isApproximate(located) ? 4 : 9)
}
function startPlacing(place: number) {
  isListing.value = false
  const located = placeOf.value?.(place)
  draft.value = located && !isApproximate(located) ? located.at : undefined
  placing.value = place
}
function stopPlacing() {
  placing.value = draft.value = undefined
}
const hasPanel = computed(() => chosen.value !== undefined || chosenStop.value !== undefined || placing.value !== undefined || screen.value.mode === 'person')

watchEffect(() => {
  if (route.name === 'map' && person.value) document.title = `Parcours ${ofPerson(displayName(person.value))} · ${APP_NAME}`
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <main v-else class="relative min-h-0 flex-1 overflow-hidden">
    <h1 class="sr-only">{{ person ? `Parcours ${ofPerson(displayName(person))}` : 'Carte' }}</h1>
    <UContainer v-if="(error && !tree) || placesError" class="py-8">
      <UAlert
        color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error ?? 'La liste des lieux n’a pas pu être lue.'"
        :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => (placesError ? retry() : reload()) }]"
      />
    </UContainer>
    <UContainer v-else-if="tree && events.length === 0 && screen.mode === 'events'" class="max-w-xl py-12 text-center">
      <h2 class="text-2xl font-semibold text-highlighted">Aucun lieu à montrer</h2>
      <p class="mt-2 text-muted">{{ isOn ? 'Aucune personne gardée par le filtre « Ancêtres directs » n’a de lieu dans sa fiche.' : 'Ajoute le lieu d’une naissance, d’un mariage ou d’un décès dans une fiche : il apparaîtra ici.' }}</p>
    </UContainer>
    <template v-else-if="tree && placeOf">
      <AtlasMap
        ref="map" :name="name" :spots="spots" :lines="lines" :dots="dots" :moving-lines="screen.mode === 'moves' ? player.movingLines.value : []" :moving-dots="screen.mode === 'moves' ? player.movingDots.value : []"
        :labels="labels" :draft="draft" :detailed="detailed" :extent="extent" :whole="whole" :has-panel="hasPanel" @choose="choose"
      />

      <div class="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 *:pointer-events-auto sm:top-4 sm:left-4" :class="hasPanel && 'sm:right-100'">
        <div v-if="screen.mode === 'person'" class="tree-float p-1">
          <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-map" @click="setMode('events')">Carte de l’arbre</UButton>
        </div>
        <template v-else>
          <div class="tree-float flex gap-1 p-1" role="group" aria-label="Ce que montre la carte">
            <UButton :color="screen.mode === 'events' ? 'primary' : 'neutral'" :variant="screen.mode === 'events' ? 'subtle' : 'ghost'" size="lg" icon="i-lucide-map-pin" :aria-pressed="screen.mode === 'events'" @click="setMode('events')">Événements</UButton>
            <UButton :color="screen.mode === 'moves' ? 'primary' : 'neutral'" :variant="screen.mode === 'moves' ? 'subtle' : 'ghost'" size="lg" icon="i-lucide-route" :aria-pressed="screen.mode === 'moves'" @click="setMode('moves')">Déplacements</UButton>
          </div>
          <div v-if="screen.mode === 'events'" class="tree-float flex gap-0.5 p-1 max-sm:order-last" role="group" aria-label="Événements affichés">
            <template v-for="kind in MAP_KINDS" :key="kind">
              <UButton
                v-if="kindCounts.get(kind) || !shownKinds.includes(kind)" size="lg" :color="shownKinds.includes(kind) ? 'primary' : 'neutral'" :variant="shownKinds.includes(kind) ? 'subtle' : 'ghost'" :icon="KIND_LOOKS[kind].icon"
                :aria-pressed="shownKinds.includes(kind)" :aria-label="`${KIND_LOOKS[kind].label}, ${kindCounts.get(kind) ?? 0}`" :title="KIND_LOOKS[kind].label" @click="toggleKind(kind)"
              >
                <span class="tabular-nums max-sm:hidden">{{ kindCounts.get(kind) ?? 0 }}</span>
              </UButton>
            </template>
          </div>
          <BranchLegend v-else-if="ancestors" class="max-sm:order-last" />
          <div class="tree-float p-1">
            <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-list" :aria-label="unplacedCount > 0 ? `Lieux, dont ${unplacedCount} non placés` : 'Lieux'" title="Tous les lieux" @click="isListing = true">
              <span class="max-lg:hidden">Lieux</span>
              <UBadge v-if="unplacedCount > 0" color="warning" variant="subtle" size="sm">{{ formatNumber(unplacedCount) }}<span class="max-sm:hidden">&nbsp;non {{ unplacedCount < 2 ? 'placé' : 'placés' }}</span></UBadge>
            </UButton>
          </div>
        </template>
      </div>

      <div class="pointer-events-none absolute inset-x-3 bottom-20 flex flex-col items-center gap-2 *:pointer-events-auto sm:bottom-4 sm:left-44" :class="hasPanel && 'max-sm:hidden sm:right-100'">
        <section v-if="screen.mode === 'events' && range && range[0] < range[1]" class="tree-float w-full p-3 sm:max-w-xl" aria-label="Période">
          <div class="flex items-center gap-3">
            <span class="w-10 text-sm font-medium text-default tabular-nums">{{ slider[0] }}</span>
            <USlider v-model="slider" class="min-w-0 flex-1" :min="range[0]" :max="range[1]" aria-label="Période affichée" />
            <span class="w-10 text-right text-sm font-medium text-default tabular-nums">{{ slider[1] }}</span>
            <UButton v-if="period" color="neutral" variant="ghost" size="sm" icon="i-lucide-x" aria-label="Toute la période" @click="years = undefined" />
          </div>
          <p class="mt-1.5 text-sm text-muted" role="status" data-testid="map-summary">
            {{ plural(filtered.shown.length - placed.unplaced.length, 'événement') }} dans {{ plural(placed.spots.length, 'lieu', 'lieux') }}<template v-if="filtered.undated > 0">, {{ plural(filtered.undated, 'autre') }} sans date précise</template>.
          </p>
        </section>
        <MapPlayer v-else-if="screen.mode === 'moves' && ancestors && journey && player.moves.value.length > 0" :player="player" @list="setQuery({ lieu: EVERYONE })" />
        <div v-else-if="screen.mode === 'moves'" class="tree-float max-w-md p-4 text-center text-sm text-default" role="status">
          <template v-if="!ancestors">Choisis d’abord l’individu racine, dans l’onglet <RouterLink class="font-medium text-primary underline underline-offset-4" :to="{ name: 'tree', params: { treeId } }">Accueil</RouterLink> : la carte suit ses ancêtres.</template>
          <template v-else>Aucun déplacement à montrer : il faut au moins un ancêtre et son enfant avec un lieu connu.</template>
        </div>
      </div>
      <p class="absolute right-3 bottom-0 text-[0.625rem] text-muted" :class="hasPanel && 'max-sm:hidden'">
        Lieux © <a class="underline" href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> (<a class="underline" href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noopener">CC BY 4.0</a>), Etalab. Contours Natural Earth.
      </p>

      <PlacePlacer v-if="placing !== undefined" v-model:draft="draft" :tree="tree" :place="placing" @close="stopPlacing" @show="map?.flyTo($event)" />
      <aside v-else-if="hasPanel" class="tree-float absolute inset-x-3 bottom-3 z-[1] flex max-h-[55%] flex-col sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:max-h-[calc(100%-2rem)] sm:w-88" :aria-label="screen.mode === 'person' ? 'Parcours' : 'Lieu choisi'">
        <template v-if="chosen">
          <header class="p-4 pr-13 pb-2" aria-live="polite">
            <h2 class="text-lg leading-tight font-semibold break-words text-highlighted">{{ chosen.name }}</h2>
            <p class="text-sm text-muted">{{ plural(chosen.events.length, 'événement') }}</p>
            <p v-if="doubt" class="mt-1 flex gap-2 text-sm text-warning"><UIcon name="i-lucide-circle-dashed" class="mt-0.5 size-4 shrink-0" />{{ doubt }}</p>
          </header>
          <div class="min-h-0 overflow-y-auto px-4 pb-4">
            <ol class="space-y-3">
              <li v-for="(event, rank) in chosenEvents.slice(0, shownEvents)" :key="rank"><MapEventItem :tree="tree" :event="event" /></li>
            </ol>
            <UButton v-if="chosenEvents.length > shownEvents" class="mt-3" color="neutral" variant="subtle" @click="shownEvents += PAGE">Afficher la suite</UButton>
            <div v-if="mayPlace" class="mt-4 space-y-2 border-t border-default pt-3">
              <UButton v-for="place in chosen.places" :key="place" color="neutral" variant="link" size="sm" icon="i-lucide-map-pin" class="p-0 text-left" @click="startPlacing(place)">Déplacer « {{ tree.places[place] }} »</UButton>
            </div>
          </div>
          <UButton class="absolute top-2 right-2" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Fermer" @click="setQuery({ lieu: undefined })" />
        </template>
        <template v-else-if="chosenStop">
          <header class="p-4 pr-13 pb-2" aria-live="polite">
            <h2 class="text-lg leading-tight font-semibold break-words text-highlighted">{{ chosenStop.name }}</h2>
            <p class="text-sm text-muted">{{ plural(chosenStop.people.length, 'personne') }}</p>
          </header>
          <ul class="min-h-0 space-y-3 overflow-y-auto px-4 pb-4 text-sm">
            <li v-for="{ home, move } in chosenStop.people" :key="home.id">
              <PersonLink :tree="tree" :person-id="home.id" />
              <p class="text-muted">{{ home.located.name }} ({{ VIA[home.via] }})</p>
              <p v-if="move" class="text-muted">Puis <PersonLink :tree="tree" :person-id="move.to.id" />, {{ move.to.located.name }}, {{ move.km === undefined ? 'distance inconnue' : formatKm(move.km) }}</p>
            </li>
          </ul>
          <UButton class="absolute top-2 right-2" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Fermer" @click="setQuery({ lieu: undefined })" />
        </template>
        <template v-else-if="screen.mode === 'person'">
          <header class="p-4 pb-2">
            <h2 class="text-lg leading-tight font-semibold break-words text-highlighted">{{ person ? displayName(person) : 'Personne introuvable' }}</h2>
            <p v-if="person?.life" class="text-sm text-muted tabular-nums">{{ person.life }}</p>
            <p v-if="pathKm !== undefined" class="text-sm text-muted">{{ pathKm < 1 ? 'Toute sa vie connue dans la même commune' : `${formatKm(pathKm)} à vol d’oiseau, d’une étape à l’autre` }}</p>
            <p v-if="path.length === 0" class="mt-1 text-sm text-muted">Aucun lieu connu pour cette personne.</p>
          </header>
          <ol class="min-h-0 space-y-3 overflow-y-auto px-4 pb-4">
            <li v-for="({ event, located, number }, rank) in path" :key="rank" class="flex gap-3">
              <span class="grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold" :class="number ? 'bg-primary text-inverted' : 'border border-dashed border-accented text-muted'">{{ number ?? '?' }}</span>
              <div class="min-w-0">
                <MapEventItem :tree="tree" :event="event" :own-id="person!.id" />
                <button v-if="located" type="button" class="cursor-pointer text-left text-sm break-words text-primary hover:underline" @click="map?.flyTo(located.at, isApproximate(located) ? 4 : 9)">{{ located.name }}</button>
                <p v-else class="text-sm break-words text-muted">{{ tree.places[event.place] }}, non placé</p>
                <p v-if="located && doubtOf(located)" class="text-xs text-warning">Lieu approximatif</p>
              </div>
            </li>
          </ol>
          <div v-if="person" class="border-t border-default p-3"><UButton class="w-full justify-center" size="lg" icon="i-lucide-user-round" :to="{ name: 'person', params: { treeId, personId: person.id } }">Ouvrir la fiche</UButton></div>
        </template>
      </aside>
      <PlacesSlideover v-model:open="isListing" :tree="tree" :events="events" :place-of="placeOf" :can-place="mayPlace" @show="showPlace" @place="startPlacing" />
    </template>
    <p v-else class="appear-late py-12 text-center text-muted" role="status">{{ summary.import ? 'Chargement de la carte…' : 'Cet arbre est vide.' }}</p>
  </main>
</template>
