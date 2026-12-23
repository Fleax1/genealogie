<script lang="ts">
const PAGE = 40
/** Sites ouverts, et lignes affichées dans chacun : revenir d'une fiche retrouve la liste comme elle était. */
const opened = ref<string[]>()
const shown = ref<Record<string, number>>({})
</script>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { countSites, repositoryHelp, yearsOnline, type RepositoryKind, type RoadmapCommune, type RoadmapRow, type RoadmapStop } from '../../../core/research/roadmap.ts'
import { readingFor } from '../../../core/research/research.ts'
import ActToFind from '../components/research/ActToFind.vue'
import PersonLink from '../components/person/PersonLink.vue'
import ReadingEditor from '../components/research/ReadingEditor.vue'
import ResearchTabs from '../components/research/ResearchTabs.vue'
import RoadmapTree from '../components/research/RoadmapTree.vue'
import TreeDot from '../components/tree/TreeDot.vue'
import { todayText, type ReadingTarget } from '../data/journal.ts'
import { entryOf } from '../data/research.ts'
import { FIELD_CHOICES, useRoadmap } from '../data/roadmap.ts'
import { formatNumber, plural, useTrees } from '../data/trees.ts'

/** Tout ce qui est à chercher, site par site, dans tous ses arbres. */
const { isLoaded } = useTrees()
const { mine, chosen, filter, change, errands, rows, stops, isReady, from } = useRoadmap()

const ICONS: Record<RepositoryKind, string> = { online: 'i-lucide-globe', closed: 'i-lucide-globe-lock', offline: 'i-lucide-unplug', townhall: 'i-lucide-building-2', unplaced: 'i-lucide-map-pin-off', nowhere: 'i-lucide-circle-help' }
const summaryOf = (treeId: number) => mine.value.find(({ id }) => id === treeId)!
const treeOf = (treeId: number) => errands.get(treeId)!.tree

function toggleTree(treeId: number) {
  const ids = chosen.value.map(({ id }) => id)
  const next = ids.includes(treeId) ? ids.filter((id) => id !== treeId) : [...ids, treeId]
  // Une liste sans arbre n'a pas de sens : le dernier reste choisi.
  if (next.length > 0) void change({ arbres: next.join(',') })
}

// Le premier site s'ouvre seul. Une recherche ouvre tout : ce qu'elle trouve doit se voir.
watch(isReady, (is) => {
  if (is) opened.value ??= stops.value.slice(0, 1).map(({ repository }) => repository.key)
}, { immediate: true })
const isOpen = ({ repository: { key } }: RoadmapStop) => filter.value.text.trim() !== '' || (opened.value ?? []).includes(key)
function toggle({ repository: { key } }: RoadmapStop) {
  const own = opened.value ?? []
  opened.value = own.includes(key) ? own.filter((one) => one !== key) : [...own, key]
}
const limitOf = ({ repository: { key } }: RoadmapStop) => shown.value[key] ?? PAGE
const more = (stop: RoadmapStop) => (shown.value = { ...shown.value, [stop.repository.key]: limitOf(stop) + PAGE })
/** Les premières lignes d'un site, sous le titre de leur commune. */
function visible(stop: RoadmapStop): (RoadmapCommune & { total: number })[] {
  let left = limitOf(stop)
  return stop.communes.flatMap((commune) => {
    if (left <= 0) return []
    const own = commune.rows.slice(0, left)
    left -= own.length
    return [{ ...commune, rows: own, total: commune.rows.length }]
  })
}

const target = ref<ReadingTarget>()
/** Arbre dont le journal reçoit la lecture. */
const targetTree = ref<number>()
async function note({ act, personIds, treeId }: RoadmapRow) {
  targetTree.value = treeId
  // La fenêtre de cet arbre doit exister pour recevoir la lecture.
  await nextTick()
  target.value = { reading: readingFor(act, personIds[0]!, todayText()) }
}
</script>

<template>
  <UContainer v-if="mine.length === 0" as="main" class="flex-1 py-16 text-center">
    <template v-if="isLoaded">
      <h1 class="text-2xl font-semibold text-highlighted">Rien à chercher en ligne pour l’instant</h1>
      <p class="mt-2 text-muted">Cette page réunit les actes à chercher dans les arbres dont tu es propriétaire.</p>
      <UButton class="mt-6" color="neutral" variant="subtle" :to="{ name: 'home' }">Voir les arbres</UButton>
    </template>
  </UContainer>
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <ResearchTabs v-if="from" :tree-id="from" />
    <div>
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Chercher en ligne</h1>
      <p class="mt-1 max-w-prose text-muted">Les actes à trouver sur chaque site d’archives{{ mine.length > 1 ? ', tous tes arbres réunis' : '' }}. Chaque site s’arrête à une année différente, et quelques grandes villes ont le leur.</p>
    </div>

    <div v-if="mine.length > 1" class="flex flex-wrap gap-2" role="group" aria-label="Arbres">
      <UButton v-for="one in mine" :key="one.id" class="max-w-full" color="neutral" :variant="chosen.includes(one) ? 'subtle' : 'outline'" :aria-pressed="chosen.includes(one)" @click="toggleTree(one.id)">
        <TreeDot :color="one.color" /> <span class="min-w-0 truncate" :class="!chosen.includes(one) && 'text-muted'">{{ one.name }}</span>
        <UIcon v-if="chosen.includes(one)" name="i-lucide-check" class="size-4 shrink-0" />
      </UButton>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <UInput :model-value="filter.text" icon="i-lucide-search" size="lg" class="w-full sm:w-72" placeholder="Nom ou commune" aria-label="Filtrer par nom ou commune" autocomplete="off" @update:model-value="change({ q: String($event) })" />
      <USelect :model-value="filter.field" :items="FIELD_CHOICES" size="lg" class="w-full sm:w-52" aria-label="Sorte d’acte" @update:model-value="change({ sorte: $event === 'all' ? '' : String($event) })" />
      <UCheckbox :model-value="filter.isDirect === true" size="lg" label="Ancêtres directs seulement" @update:model-value="change({ directs: $event === true ? '1' : '' })" />
    </div>

    <RoadmapTree v-for="one in chosen" :key="one.id" :summary="one" @ready="$event ? errands.set(one.id, $event) : errands.delete(one.id)" />

    <template v-if="isReady">
      <p class="text-sm text-muted tabular-nums" role="status">{{ plural(rows.length, 'acte') }}, {{ countSites(stops) === 0 ? 'aucun site en ligne' : `${plural(countSites(stops), 'site')} en ligne` }}</p>
      <p v-if="rows.length === 0" class="text-muted">Aucun acte à chercher avec ces choix.</p>
      <section v-for="stop in stops" :key="stop.repository.key" class="rounded-xl bg-default ring ring-default" :aria-label="stop.repository.title">
        <div class="flex items-center gap-1 p-4 sm:gap-4 sm:px-5">
          <h2 class="min-w-0 flex-1">
            <button type="button" class="flex w-full cursor-pointer items-center gap-3 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-primary" :aria-expanded="isOpen(stop)" @click="toggle(stop)">
              <UIcon :name="ICONS[stop.repository.kind]" class="size-5 shrink-0 text-primary" />
              <span class="min-w-0 flex-1">
                <span class="block font-semibold break-words text-highlighted sm:text-lg">{{ stop.repository.title }}</span>
                <span class="block text-sm font-normal text-muted tabular-nums">{{ plural(stop.count, 'acte') }}<template v-if="stop.repository.kind !== 'nowhere'">, {{ plural(stop.communes.length, 'commune') }}</template></span>
              </span>
              <UIcon name="i-lucide-chevron-down" class="size-5 shrink-0 text-muted transition-transform" :class="isOpen(stop) && 'rotate-180'" />
            </button>
          </h2>
          <UBadge v-if="stop.repository.kind === 'closed'" color="warning" variant="subtle">Site coupé</UBadge>
          <UButton v-else-if="stop.repository.site" color="neutral" variant="subtle" icon="i-lucide-external-link" :href="stop.repository.site.registers ?? stop.repository.site.url" target="_blank" rel="noopener noreferrer" :aria-label="`Ouvrir le site : ${stop.repository.title}`"><span class="max-sm:hidden">Ouvrir le site</span></UButton>
        </div>
        <div v-if="isOpen(stop)" class="space-y-6 border-t border-default p-4 sm:p-5">
          <p v-if="repositoryHelp(stop.repository)" class="max-w-prose text-sm text-muted">
            {{ repositoryHelp(stop.repository) }}
            <a v-if="stop.repository.kind === 'closed'" class="text-primary underline underline-offset-4" :href="stop.repository.site!.url" target="_blank" rel="noopener noreferrer">Vérifier sur le site</a>
          </p>
          <p v-if="yearsOnline(stop.repository)" class="max-w-prose text-sm text-muted">
            <span class="font-medium text-default">Années en ligne :</span> {{ yearsOnline(stop.repository) }}
            <a v-if="stop.repository.site!.registers && stop.repository.site!.registers !== stop.repository.site!.url" class="text-primary underline underline-offset-4" :href="stop.repository.site!.url" target="_blank" rel="noopener noreferrer">Accueil du site</a>
          </p>
          <section v-for="commune in visible(stop)" :key="commune.key" :aria-label="commune.title || 'Commune inconnue'">
            <div class="flex items-center justify-between gap-3">
              <h3 class="min-w-0 font-semibold break-words text-highlighted">{{ commune.title || 'Commune inconnue' }} <span class="text-sm font-normal text-muted tabular-nums">{{ plural(commune.total, 'acte') }}</span></h3>
              <UButton v-if="commune.link?.url" class="shrink-0" color="primary" variant="soft" trailing-icon="i-lucide-external-link" :href="commune.link.url" target="_blank" rel="noopener noreferrer" :aria-label="`Ouvrir les registres : ${commune.title}`">Ouvrir les registres</UButton>
            </div>
            <p v-if="commune.link?.isUnlisted" class="mt-1 max-w-prose text-sm text-muted">Ce nom n’est pas dans la liste du site. La commune y est peut-être sous un autre nom, souvent l’ancien.</p>
            <ul class="mt-1 divide-y divide-default">
              <li v-for="row in commune.rows" :key="`${row.treeId}.${row.key}`" class="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
                <div class="min-w-0">
                  <p class="break-words"><PersonLink :tree="treeOf(row.treeId)" :person-id="row.personIds[0]!" /></p>
                  <p v-if="treeOf(row.treeId).personOf.get(row.personIds[0]!)?.life" class="text-sm text-muted tabular-nums">{{ treeOf(row.treeId).personOf.get(row.personIds[0]!)!.life }}</p>
                  <p v-if="mine.length > 1" class="mt-0.5 flex items-center gap-1.5 text-sm text-muted"><TreeDot :color="summaryOf(row.treeId).color" /> <span class="min-w-0 truncate">{{ summaryOf(row.treeId).name }}</span></p>
                </div>
                <ActToFind :tree="treeOf(row.treeId)" :act="row.act" />
                <div class="flex items-start gap-1 sm:justify-end">
                  <UButton color="neutral" variant="subtle" icon="i-lucide-file-plus-2" :to="entryOf(row.treeId, row.personIds[0]!, row.act)">Saisir l’acte</UButton>
                  <UButton color="neutral" variant="ghost" icon="i-lucide-notebook-pen" aria-label="Noter un registre lu" title="Noter un registre lu" @click="note(row)" />
                </div>
              </li>
            </ul>
          </section>
          <div v-if="stop.count > limitOf(stop)" class="text-center">
            <UButton color="neutral" variant="subtle" @click="more(stop)">Afficher la suite ({{ formatNumber(limitOf(stop)) }} sur {{ formatNumber(stop.count) }})</UButton>
          </div>
        </div>
      </section>
    </template>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">Lecture des arbres…</p>
    <ReadingEditor v-if="targetTree !== undefined && errands.has(targetTree)" :key="targetTree" v-model:target="target" :tree="treeOf(targetTree)" />
  </UContainer>
</template>
