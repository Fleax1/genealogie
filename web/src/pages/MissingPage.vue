<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { FIELD_LABELS, MISSING_FIELDS, STATE_LABELS, type MissingField } from '../../../core/research/missing.ts'
import { countStates, listMissing, missingCsv, type PlaceEvent } from '../../../core/research/missing-list.ts'
import { canEdit } from '../../../core/sharing/sharing.ts'
import { listByName } from '../../../core/tree/search.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import GapSelection from '../components/research/GapSelection.vue'
import MissingTable from '../components/research/MissingTable.vue'
import MissingTree from '../components/research/MissingTree.vue'
import { emptyFilter, filterOf, missingSort as sort, savedFilters, shownFields, useMissing, type SavedFilter } from '../data/missing.ts'
import { useTreeData } from '../data/tree-data.ts'
import { plural, summaryOf } from '../data/trees.ts'

const treeId = Number(useRoute().params.treeId)
const summary = computed(() => summaryOf(treeId))
const { error, reload } = useTreeData(() => treeId)
const { tree, statusesOf, periodsOf, mark } = useMissing(() => treeId)
const { ancestors, isKept, isOn, hasRoot, settings, update } = useAncestorFilter(() => treeId)
const toast = useToast()

const filter = filterOf(treeId)
const fields = computed(() => MISSING_FIELDS.filter((field) => shownFields.value.includes(field)))
const base = computed(() => (tree.value ? listByName(tree.value.searchIndex(), isKept.value).map(({ id }) => id) : []))
const counts = computed(() => (statusesOf.value ? countStates(base.value, statusesOf.value) : undefined))
const ids = computed(() =>
  tree.value && statusesOf.value
    ? listMissing({ tree: tree.value, index: tree.value.searchIndex(), statusesOf: statusesOf.value, isKept: isKept.value }, filter.value, sort.value)
    : [])

const places: { value: PlaceEvent; label: string }[] = [
  { value: 'any', label: 'Lieu' }, { value: 'birth', label: 'Né à' }, { value: 'marriage', label: 'Marié à' }, { value: 'death', label: 'Mort à' },
]
const conditions = computed(() =>
  MISSING_FIELDS.flatMap((field) => {
    const states = filter.value.states[field]
    return states?.length ? [{ field, label: `${FIELD_LABELS[field]} : ${states.map((state) => STATE_LABELS[state].toLowerCase()).join(' ou ')}` }] : []
  }))
const isFiltered = computed(() => conditions.value.length > 0 || filter.value.name.trim() !== '' || filter.value.place.trim() !== '')
function drop(field: MissingField) {
  const states = { ...filter.value.states }
  delete states[field]
  filter.value = { ...filter.value, states }
}

const toggleField = (field: MissingField, isShown: boolean) => {
  shownFields.value = MISSING_FIELDS.filter((one) => (one === field ? isShown : shownFields.value.includes(one)))
}

const isSaving = ref(false)
const label = ref('')
function save() {
  const name = label.value.trim()
  if (!name) return
  const { side, from, to } = settings.value
  const saved: SavedFilter = { label: name, filter: JSON.parse(JSON.stringify(filter.value)), ancestors: isOn.value ? { side, from, to } : null }
  savedFilters.value = [...savedFilters.value.filter((one) => one.label !== name), saved].toSorted((a, b) => a.label.localeCompare(b.label, 'fr'))
  isSaving.value = false
  label.value = ''
  toast.add({ title: `Filtre « ${name} » enregistré`, icon: 'i-lucide-check', color: 'success' })
}
const isListing = ref(false)
function apply({ filter: saved, ancestors: wanted }: SavedFilter) {
  filter.value = JSON.parse(JSON.stringify(saved))
  isListing.value = false
  if (wanted && !hasRoot.value) toast.add({ title: 'Cet arbre n’a pas de racine', description: 'Le filtre s’applique sans « Ancêtres directs ».', icon: 'i-lucide-flag' })
  update(wanted ? { side: undefined, from: undefined, to: undefined, ...wanted, isOn: hasRoot.value } : { isOn: false })
}

/** Personnes cochées. undefined : le tableau n'a pas de cases à cocher. */
const selection = ref<ReadonlySet<number>>()
const isMarking = ref(false)
function toggle(id: number) {
  const next = new Set(selection.value)
  if (!next.delete(id)) next.add(id)
  selection.value = next
}
async function markMany(people: number[], field: MissingField, isMarked: boolean) {
  isMarking.value = true
  await mark(people, field, isMarked)
  isMarking.value = false
}
// Un autre import ou une fiche supprimée change les personnes : le choix ne garde que celles qui restent.
watch(() => tree.value?.personOf, (personOf) => {
  if (personOf && selection.value) selection.value = new Set([...selection.value].filter((id) => personOf.has(id)))
})

function download() {
  if (!tree.value || !statusesOf.value || !periodsOf.value) return
  const { personOf } = tree.value
  const text = missingCsv(ids.value.map((id) => personOf.get(id)!), { fields: fields.value, statusesOf: statusesOf.value, periodsOf: periodsOf.value, sosaOf: (id) => ancestors.value?.numbers.get(id) })
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const name = `${summary.value?.name ?? 'arbre'} - informations manquantes.csv`.replace(/[\\/:*?"<>|]/g, '-')
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
</script>

<template>
  <MissingTree v-if="!summary" />
  <main v-else class="flex min-h-0 flex-1 flex-col [--name:10rem] sm:[--name:14.5rem]">
    <div class="space-y-3 border-b border-default px-3 py-3 sm:px-6 sm:py-4">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 class="text-xl font-semibold tracking-tight text-highlighted sm:text-2xl">Informations manquantes</h1>
        <p v-if="tree" class="text-sm text-muted tabular-nums" role="status">{{ plural(ids.length, 'personne') }}</p>
        <div v-if="tree" class="flex gap-2 sm:ml-auto">
          <UButton
            v-if="canEdit(summary.access)" color="neutral" :variant="selection ? 'soft' : 'outline'" icon="i-lucide-list-checks" aria-label="Choisir des personnes"
            title="Choisir des personnes, pour ignorer ce qui est introuvable" :aria-pressed="selection !== undefined" @click="selection = selection ? undefined : new Set()"
          >
            <span class="max-md:hidden">Choisir</span>
          </UButton>
          <UPopover v-model:open="isListing" :content="{ align: 'end' }">
            <UButton color="neutral" variant="outline" icon="i-lucide-bookmark" aria-label="Filtres enregistrés" title="Filtres enregistrés"><span class="max-md:hidden">Filtres enregistrés</span></UButton>
            <template #content>
              <div class="w-72 p-1.5">
                <p v-if="savedFilters.length === 0" class="p-2.5 text-sm text-muted">Aucun filtre enregistré. Filtre le tableau, puis choisis « Enregistrer ce filtre ».</p>
                <ul v-else>
                  <li v-for="saved in savedFilters" :key="saved.label" class="flex items-center gap-1">
                    <UButton class="min-w-0 flex-1" color="neutral" variant="ghost" @click="apply(saved)"><span class="truncate">{{ saved.label }}</span></UButton>
                    <UButton color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Supprimer le filtre ${saved.label}`" @click="savedFilters = savedFilters.filter((one) => one !== saved)" />
                  </li>
                </ul>
              </div>
            </template>
          </UPopover>
          <UPopover :content="{ align: 'end' }">
            <UButton color="neutral" variant="outline" icon="i-lucide-columns-3" aria-label="Colonnes" title="Colonnes"><span class="max-md:hidden">Colonnes</span></UButton>
            <template #content>
              <div class="w-64 space-y-3 p-4">
                <USwitch v-for="field in MISSING_FIELDS" :key="field" :model-value="shownFields.includes(field)" :label="FIELD_LABELS[field]" @update:model-value="toggleField(field, $event)" />
                <p class="text-xs text-muted">Une colonne masquée ne compte pas non plus dans les pastilles des arbres.</p>
              </div>
            </template>
          </UPopover>
          <UButton color="neutral" variant="outline" icon="i-lucide-download" aria-label="Exporter en CSV" title="Exporter la liste affichée en CSV" :disabled="ids.length === 0" @click="download"><span class="max-md:hidden">Exporter en CSV</span></UButton>
          <UButton v-if="summary.access.canDownload" color="neutral" variant="outline" icon="i-lucide-printer" aria-label="Imprimer" title="Imprimer la liste affichée" :disabled="ids.length === 0 || fields.length === 0" :to="{ name: 'print', params: { treeId }, query: { document: 'lacunes' } }"><span class="max-md:hidden">Imprimer</span></UButton>
        </div>
      </div>
      <div v-if="tree" class="flex flex-wrap items-center gap-2">
        <UInput v-model="filter.name" icon="i-lucide-search" class="max-sm:w-full sm:w-56" placeholder="Prénom ou nom" aria-label="Filtrer par nom" autocomplete="off" />
        <UFieldGroup class="max-sm:w-full">
          <USelect v-model="filter.event" :items="places" class="w-28" aria-label="Événement du lieu" />
          <UInput v-model="filter.place" class="max-sm:flex-1 sm:w-44" placeholder="Commune" aria-label="Filtrer par commune" autocomplete="off" />
        </UFieldGroup>
        <UButton v-for="condition in conditions" :key="condition.field" color="primary" variant="soft" trailing-icon="i-lucide-x" :aria-label="`Retirer le filtre ${condition.label}`" @click="drop(condition.field)">{{ condition.label }}</UButton>
        <template v-if="isFiltered">
          <UPopover v-model:open="isSaving">
            <UButton color="neutral" variant="ghost" icon="i-lucide-bookmark-plus">Enregistrer ce filtre</UButton>
            <template #content>
              <form class="flex gap-2 p-3" @submit.prevent="save">
                <UInput v-model="label" placeholder="Nom du filtre" aria-label="Nom du filtre" maxlength="60" autofocus />
                <UButton type="submit" :disabled="!label.trim()">Enregistrer</UButton>
              </form>
            </template>
          </UPopover>
          <UButton color="neutral" variant="ghost" icon="i-lucide-eraser" @click="filter = emptyFilter()">Tout effacer</UButton>
        </template>
      </div>
    </div>

    <UContainer v-if="error && !tree" class="py-8">
      <UAlert color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    </UContainer>
    <template v-else-if="tree && statusesOf && periodsOf && counts">
      <GapSelection v-if="selection" v-model:selection="selection" :ids="ids" :fields="fields" :statuses-of="statusesOf" :is-busy="isMarking" @mark="markMany" @close="selection = undefined" />
      <p v-if="ids.length === 0" class="px-3 py-8 text-center text-muted sm:px-6">Personne ne correspond à ces filtres.</p>
      <MissingTable v-model:filter="filter" v-model:sort="sort" :tree="tree" :ids="ids" :fields="fields" :statuses-of="statusesOf" :periods-of="periodsOf" :counts="counts" :can-mark="canEdit(summary.access)" :selection="selection" :class="ids.length === 0 && 'flex-none'" @mark="(id, field, isMarked) => mark([id], field, isMarked)" @toggle="toggle" />
    </template>
    <p v-else class="appear-late py-12 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>
  </main>
</template>
