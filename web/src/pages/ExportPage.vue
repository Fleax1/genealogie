<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { branchOf, type BranchChoice } from '../../../core/branch.ts'
import type { ExportFormat } from '../../../core/gedcom/export.ts'
import { displayName } from '../../../core/names.ts'
import { isOwner } from '../../../core/sharing.ts'
import type { ExportJob } from '../../../core/trees.ts'
import { api, exportUrl } from '../api.ts'
import MissingTree from '../components/MissingTree.vue'
import PersonPicker from '../components/PersonPicker.vue'
import TreeDot from '../components/TreeDot.vue'
import { useTreeData } from '../tree-data.ts'
import { formatNumber, formatSize, messageOf, plural, useTrees } from '../trees.ts'

const { trees } = useTrees()
const treeId = Number(useRoute().params.treeId)
const tree = computed(() => trees.value.find(({ id }) => id === treeId))
const owns = computed(() => tree.value !== undefined && isOwner(tree.value.access))
const { tree: treeData } = useTreeData(() => treeId)

const format = ref<ExportFormat>('gdz')
const formats: { value: ExportFormat; label: string; description: string }[] = [
  { value: 'gdz', label: 'GDZ, avec les images', description: 'Le plus complet, et le bon choix pour garder une copie. Un seul fichier contient l’arbre, les images, les photos et les portraits.' },
  { value: 'ged7', label: 'GEDCOM 7, sans les images', description: 'Un fichier léger, pour un logiciel récent.' },
  { value: 'ged551', label: 'GEDCOM 5.5.1, sans les images', description: 'L’ancienne version, que tous les logiciels lisent. Ce qu’elle ne prévoit pas passe dans des notes, et la liste s’affiche.' },
]
const kind = ref<BranchChoice['kind']>('all')
const kinds = computed((): { value: BranchChoice['kind']; label: string; description?: string }[] => [
  { value: 'all', label: tree.value?.access.branch ? 'Toute la branche partagée' : 'Tout l’arbre' },
  { value: 'ancestors', label: 'Une personne et ses ancêtres' },
  { value: 'descendants', label: 'Une personne et ses descendants', description: 'Avec leurs conjoints.' },
])
const personId = ref<number>()
const isPicking = ref(false)
watch(() => tree.value?.root?.id, (root) => (personId.value ??= root), { immediate: true })
const person = computed(() => (personId.value === undefined ? undefined : treeData.value?.personOf.get(personId.value)))
function choose({ id }: { id: number }) {
  personId.value = id
  isPicking.value = false
}
const branch = computed<BranchChoice | undefined>(() => (kind.value === 'all' ? { kind: 'all' } : personId.value === undefined ? undefined : { kind: kind.value, personId: personId.value }))
const size = computed(() => (treeData.value && branch.value && branch.value.kind !== 'all' ? branchOf(treeData.value, branch.value)?.people.size : undefined))

const job = ref<ExportJob>()
const error = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
/** Change à chaque demande : la réponse d'une ancienne ne compte plus. */
let turn = 0
function forget() {
  turn++
  clearTimeout(timer)
  job.value = undefined
  error.value = ''
}
// Un autre choix demande un autre fichier.
watch([format, branch], forget)
onUnmounted(forget)

async function follow(mine: number) {
  try {
    const next = await api.readExport(treeId)
    if (mine !== turn) return
    if (!next || next.id !== job.value?.id) {
      forget()
      error.value = 'La préparation a été interrompue. Recommence.'
      return
    }
    job.value = next
  } catch {
    // Une coupure passagère : la question est posée de nouveau.
  }
  if (mine === turn && job.value?.state === 'running') timer = setTimeout(() => void follow(mine), 700)
}
async function prepare() {
  if (!branch.value) return
  forget()
  const mine = turn
  job.value = { id: '', format: format.value, state: 'running' }
  try {
    const started = await api.startExport(treeId, format.value, branch.value)
    if (mine !== turn) return
    job.value = started
    await follow(mine)
  } catch (cause) {
    if (mine !== turn) return
    job.value = undefined
    error.value = messageOf(cause)
  }
}
const result = computed(() => (job.value?.state === 'ready' ? job.value.result : undefined))
const lost = computed(() => result.value?.losses.filter(({ isKept }) => !isKept) ?? [])
const moved = computed(() => result.value?.losses.filter(({ isKept }) => isKept) ?? [])
const summary = computed(() => {
  if (!result.value) return ''
  const { individuals, families, sources, images } = result.value.counts
  return [plural(individuals, 'personne'), plural(families, 'famille'), plural(sources, 'source'), ...(images > 0 ? [plural(images, 'image')] : [])].join(', ')
})
const warnings = computed(() => {
  if (!result.value) return []
  const { missing, leftOut, unreadable } = result.value
  return [
    ...(leftOut > 0 ? [`${plural(leftOut, 'image reste', 'images restent')} dans l’appli : ce format n’en contient pas.`] : []),
    ...(missing > 0 ? [`${plural(missing, 'image citée manquait', 'images citées manquaient')} déjà dans l’arbre.`] : []),
    ...(unreadable > 0 ? [`${plural(unreadable, 'ligne illisible', 'lignes illisibles')} du fichier importé ${unreadable > 1 ? 'ne sont pas réécrites' : 'n’est pas réécrite'}.`] : []),
  ]
})
</script>

<template>
  <MissingTree v-if="!tree" />
  <UContainer v-else-if="!tree.access.canDownload" as="main" class="flex-1 py-16 text-center">
    <h1 class="text-2xl font-semibold text-highlighted">Le téléchargement n’est pas ouvert pour toi</h1>
    <p class="mt-2 text-muted">Le propriétaire de l’arbre peut l’autoriser.</p>
    <UButton class="mt-6" color="neutral" variant="subtle" :to="{ name: 'tree', params: { treeId } }">Voir l’arbre</UButton>
  </UContainer>
  <UContainer v-else-if="!tree.import" as="main" class="flex-1 py-16 text-center">
    <h1 class="text-2xl font-semibold text-highlighted">Cet arbre est encore vide</h1>
    <UButton class="mt-6" color="neutral" variant="subtle" :to="{ name: 'tree', params: { treeId } }">Voir l’arbre</UButton>
  </UContainer>
  <UContainer v-else as="main" class="flex-1 py-10">
    <div class="mx-auto max-w-2xl space-y-8">
      <div>
        <RouterLink :to="{ name: 'tree', params: { treeId } }" class="inline-flex items-center gap-2 rounded-sm text-sm text-muted hover:text-default"><TreeDot :color="tree.color" /> {{ tree.name }}</RouterLink>
        <h1 class="mt-1 text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">{{ owns ? 'Exporter l’arbre' : tree.access.branch ? 'Télécharger la branche' : 'Télécharger l’arbre' }}</h1>
        <p v-if="owns" class="mt-2 text-muted">Télécharge ton arbre dans un fichier, pour en garder une copie ou l’ouvrir dans un autre logiciel. Rien ne change dans l’appli.</p>
        <p v-else class="mt-2 text-muted">Garde ta propre copie de {{ tree.access.branch ? 'cette branche' : 'cet arbre' }}, ou ouvre-la dans un autre logiciel. Ce que tu y changes ne revient pas dans l’arbre d’origine. Le propriétaire voit que tu l’as téléchargé.</p>
      </div>

      <URadioGroup v-model="format" legend="Quel fichier ?" :items="formats" variant="card" size="lg" :ui="{ legend: 'text-lg font-semibold text-highlighted mb-2' }" />

      <div class="space-y-4">
        <URadioGroup v-model="kind" legend="Qui ?" :items="kinds" variant="card" size="lg" :ui="{ legend: 'text-lg font-semibold text-highlighted mb-2' }" />
        <div v-if="kind !== 'all'" class="space-y-4 rounded-xl bg-default p-4 ring ring-default" data-testid="branch">
          <div v-if="person" class="flex flex-wrap items-center justify-between gap-3">
            <p class="min-w-0">
              <span class="font-medium text-highlighted">{{ displayName(person) }}</span> <span class="text-sm text-muted tabular-nums">{{ person.life }}</span>
              <span v-if="size !== undefined" class="block text-sm text-muted">{{ plural(size, 'personne') }} dans cette branche</span>
            </p>
            <UButton color="neutral" variant="subtle" @click="isPicking = !isPicking">{{ isPicking ? 'Fermer' : 'Changer de personne' }}</UButton>
          </div>
          <p v-else class="text-default">Choisis la personne d’où part la branche.</p>
          <PersonPicker v-if="!person || isPicking" :tree-id="treeId" @choose="choose" />
          <p class="text-sm text-muted">Les sources et les images de ces personnes suivent. <template v-if="!tree.access.branch">Un témoin resté en dehors garde son nom, en toutes lettres.</template></p>
        </div>
      </div>

      <UAlert v-if="tree.access.seesLiving" color="warning" variant="subtle" icon="i-lucide-eye" description="Le fichier contient aussi les personnes vivantes. Vérifie à qui tu l’envoies." />
      <UAlert v-else color="neutral" variant="subtle" icon="i-lucide-eye-off" description="Comme dans l’appli, les personnes vivantes apparaissent dans le fichier sous le nom «&nbsp;Personne vivante&nbsp;», sans aucune information." />
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      <UAlert v-if="job?.state === 'failed'" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="job.message" />

      <section v-if="result && job" class="space-y-5 rounded-xl bg-default p-5 ring ring-default" aria-live="polite" data-testid="result">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="min-w-0 flex-1 basis-60">
            <h2 class="font-semibold break-words text-highlighted">{{ result.fileName }}</h2>
            <p class="text-sm text-muted">{{ summary }}. {{ formatSize(result.size) }}.</p>
          </div>
          <UButton size="lg" icon="i-lucide-download" :href="exportUrl(treeId, job.id)" external download>Télécharger</UButton>
        </div>
        <ul v-if="warnings.length > 0" class="space-y-1 text-default">
          <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
        </ul>
        <div v-if="lost.length > 0">
          <h3 class="font-medium text-highlighted">Absent de ce fichier</h3>
          <ul class="mt-1 divide-y divide-default text-sm">
            <li v-for="{ label, count } in lost" :key="label" class="flex justify-between gap-4 py-2"><span>{{ label }}</span><span class="text-muted tabular-nums">{{ formatNumber(count) }}</span></li>
          </ul>
        </div>
        <div v-if="moved.length > 0">
          <h3 class="font-medium text-highlighted">Gardé, mais écrit autrement</h3>
          <ul class="mt-1 divide-y divide-default text-sm">
            <li v-for="{ label, count } in moved" :key="label" class="flex justify-between gap-4 py-2"><span>{{ label }}</span><span class="text-muted tabular-nums">{{ formatNumber(count) }}</span></li>
          </ul>
        </div>
        <p v-if="lost.length === 0 && moved.length === 0 && warnings.length === 0" class="flex items-center gap-2 text-default"><UIcon name="i-lucide-check" class="size-5 shrink-0 text-success" /> Rien n’est laissé de côté.</p>
        <p class="text-sm text-muted">Le fichier reste prêt pendant une heure.<template v-if="owns"> Tu peux le modifier dans un autre logiciel, puis le réimporter dans cet arbre : l’appli te montrera ce qui a changé.</template></p>
      </section>
      <UButton v-else size="xl" block icon="i-lucide-file-output" :loading="job?.state === 'running'" :disabled="!branch" @click="prepare">
        {{ job?.state === 'running' ? 'Préparation du fichier…' : 'Préparer le fichier' }}
      </UButton>
    </div>
  </UContainer>
</template>
