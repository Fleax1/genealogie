<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { canEdit } from '../../../core/sharing.ts'
import { AGE_MEASURES, groupJobs, jobHandovers, selectPeople, type JobAxis, type Sex } from '../../../core/statistics.ts'
import { useAncestorFilter } from '../ancestor-filter.ts'
import AgeCard from '../components/AgeCard.vue'
import JobGrid from '../components/JobGrid.vue'
import JobHandovers from '../components/JobHandovers.vue'
import JobLineage from '../components/JobLineage.vue'
import JobRanking from '../components/JobRanking.vue'
import MissingTree from '../components/MissingTree.vue'
import PeopleSlideover from '../components/PeopleSlideover.vue'
import StatTile from '../components/StatTile.vue'
import { centuryLabel, factsIn, includesVague, readList, SEX_LABELS, settingsOf, type ListKey, type PeopleList, type Theme } from '../statistics.ts'
import { useTreeData } from '../tree-data.ts'
import { formatNumber, plural, useTrees } from '../trees.ts'

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, error, reload } = useTreeData(() => treeId)
const { ancestors, isKept, isOn } = useAncestorFilter(() => treeId)

const settings = settingsOf(treeId)
const set = (change: Partial<typeof settings.value>) => (settings.value = { ...settings.value, ...change })
const facts = computed(() => tree.value && factsIn(tree.value))
const selection = computed(() => facts.value && selectPeople(facts.value, settings.value, isKept.value))
const groups = computed(() => (selection.value ? groupJobs(selection.value) : []))
const axis = ref<JobAxis>('century')

const themes: { value: Theme; label: string; icon: string }[] = [{ value: 'jobs', label: 'Métiers', icon: 'i-lucide-hammer' }, { value: 'ages', label: 'Âges', icon: 'i-lucide-hourglass' }]
const sexes = [{ value: 'all', label: 'Hommes et femmes' }, ...(['M', 'F', 'U'] as const).map((value) => ({ value, label: SEX_LABELS[value] }))]
const centuries = computed(() => {
  const known = new Set(facts.value?.people.map(({ century }) => century ?? ('none' as const)))
  if (settings.value.century !== undefined) known.add(settings.value.century)
  const numbers = [...known].filter((one) => one !== 'none').sort((a, b) => a - b)
  return [
    { value: 'all', label: 'Toutes les naissances' }, ...numbers.map((one) => ({ value: String(one), label: `Nés au ${centuryLabel(one)} siècle` })),
    ...(known.has('none') ? [{ value: 'none', label: 'Naissance non datée' }] : []),
  ]
})
const isFiltered = computed(() => settings.value.sex !== undefined || settings.value.century !== undefined || settings.value.place.trim() !== '')
const hasHidden = computed(() => tree.value?.people.some((person) => person.isHidden))

const workers = computed(() => selection.value?.people.filter(({ jobs }) => jobs.length > 0).length ?? 0)
const jobless = computed(() => selection.value?.people.filter(({ isJobless }) => isJobless).length ?? 0)
const handed = computed(() => (selection.value ? jobHandovers(selection.value).any : { known: [], same: [] }))
const share = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)} %` : '–')

const LONGEVITY = 'Les ancêtres directs ont tous vécu assez longtemps pour avoir des enfants : cet âge est plus élevé que celui de leurs frères et sœurs.'

/** La liste est dans l'adresse. Le bouton « Précédent » la ferme, et revenir d'une fiche la rouvre. */
const listKey = computed(() => (route.name === 'statistics' && typeof route.query.liste === 'string' ? route.query.liste : undefined))
const open = (...key: ListKey) => router.push({ query: { liste: key.join('|') } })
/** Garde la dernière liste pendant que le panneau se ferme. */
const list = computed<PeopleList | undefined>((previous) => (listKey.value === undefined ? previous : selection.value && readList(listKey.value, selection.value)))
const close = () => router.replace({ query: {} })
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-5 py-6 sm:py-8">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Statistiques</h1>
      <div class="flex gap-1 rounded-lg bg-elevated/60 p-1" role="group" aria-label="Thème">
        <UButton
          v-for="{ value, label, icon } in themes" :key="value" :color="settings.theme === value ? 'primary' : 'neutral'" :variant="settings.theme === value ? 'subtle' : 'ghost'" :icon="icon"
          :aria-pressed="settings.theme === value" @click="set({ theme: value })"
        >
          {{ label }}
        </UButton>
      </div>
    </div>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="tree && facts && selection">
      <div class="space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <USelect class="max-sm:flex-1 sm:w-48" :model-value="settings.sex ?? 'all'" :items="sexes" aria-label="Sexe" @update:model-value="set({ sex: $event === 'all' ? undefined : ($event as Sex) })" />
          <USelect
            class="max-sm:flex-1 sm:w-52" :model-value="String(settings.century ?? 'all')" :items="centuries" aria-label="Période de naissance"
            @update:model-value="set({ century: $event === 'all' ? undefined : $event === 'none' ? 'none' : Number($event) })"
          />
          <UInput class="max-sm:w-full sm:w-48" :model-value="settings.place" icon="i-lucide-map-pin" placeholder="Commune" aria-label="Filtrer par commune" autocomplete="off" @update:model-value="set({ place: String($event) })" />
          <UButton v-if="isFiltered" color="neutral" variant="ghost" icon="i-lucide-eraser" @click="set({ sex: undefined, century: undefined, place: '' })">Tout effacer</UButton>
          <USwitch v-if="settings.theme === 'ages'" v-model="includesVague" class="sm:ml-auto" label="Compter les dates imprécises" />
        </div>
        <p class="text-sm text-muted"><span role="status">{{ plural(selection.people.length, 'personne') }}</span>. Touche un nombre ou une barre pour voir les personnes.<template v-if="hasHidden"> Les personnes vivantes masquées ne sont pas comptées.</template></p>
      </div>

      <template v-if="settings.theme === 'jobs'">
        <div class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <StatTile label="Personnes au métier connu" :value="formatNumber(workers)" :detail="`${share(workers, selection.people.length)} de la sélection`" :is-link="workers > 0" @open="open('known')" />
          <StatTile label="Métiers différents" :value="formatNumber(groups.length)" />
          <StatTile label="Métier d’un parent repris" :value="share(handed.same.length, handed.known.length)" :detail="`${formatNumber(handed.same.length)} sur ${plural(handed.known.length, 'enfant')}`" :is-link="handed.same.length > 0" @open="open('handover', 'any', 'same')" />
          <StatTile label="Personnes sans profession" :value="formatNumber(jobless)" detail="d’après le fichier" :is-link="jobless > 0" @open="open('jobless')" />
        </div>
        <p v-if="groups.length === 0" class="rounded-xl bg-default p-6 text-center text-muted ring ring-default">Aucun métier connu dans cette sélection.</p>
        <div class="grid items-start gap-4 lg:grid-cols-2">
          <JobRanking v-if="groups.length > 0" :groups="groups" @open="open('job', $event)" />
          <JobGrid v-if="groups.length > 0" v-model:axis="axis" :facts="facts" :selection="selection" :groups="groups" @open="(...cell) => open('grid', ...cell)" />
          <JobHandovers v-if="groups.length > 0" :selection="selection" @open="(...part) => open('handover', ...part)" />
          <JobLineage v-if="summary.root" :tree="tree" :root-id="summary.root.id" />
          <p v-else-if="canEdit(summary.access)" class="rounded-xl bg-default p-5 text-sm text-muted ring ring-default">Choisis un individu racine, dans l’onglet Accueil, pour suivre les métiers le long de sa lignée.</p>
        </div>
      </template>
      <div v-else class="grid items-start gap-4 lg:grid-cols-2">
        <AgeCard v-for="measure in AGE_MEASURES" :key="measure" :measure="measure" :selection="selection" :includes-vague="includesVague" :note="measure === 'death' && isOn ? LONGEVITY : undefined" @open="open(...$event)" />
      </div>
      <PeopleSlideover :open="listKey !== undefined" :tree="tree" :list="list" :sosa-of="(id) => ancestors?.numbers.get(id)" @update:open="!$event && close()" />
    </template>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>
  </UContainer>
</template>
