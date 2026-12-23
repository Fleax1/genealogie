<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ancestorProgress } from '../../../core/research/progress.ts'
import { ofPerson, shortGiven } from '../../../core/text/names.ts'
import { canEdit, canModify, canPropose, isOwner, seesActs } from '../../../core/sharing/sharing.ts'
import { TREE_STATUSES, type ImportReport as Report, type TreeStatus } from '../../../core/tree/trees.ts'
import { api } from '../api.ts'
import type { ActionGroup, MenuAction } from '../ui/actions.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import ActionMenu from '../components/app/ActionMenu.vue'
import AncestorProgress from '../components/research/AncestorProgress.vue'
import ImportReport from '../components/tree/ImportReport.vue'
import JobProgress from '../components/tree/JobProgress.vue'
import MissingTree from '../components/research/MissingTree.vue'
import NextActs from '../components/research/NextActs.vue'
import OnThisDay from '../components/tree/OnThisDay.vue'
import PersonCard from '../components/person/PersonCard.vue'
import PersonPicker from '../components/editor/PersonPicker.vue'
import StartTree from '../components/tree/StartTree.vue'
import TreeDot from '../components/tree/TreeDot.vue'
import ToDoList from '../components/tree/ToDoList.vue'
import TreeForm from '../components/tree/TreeForm.vue'
import { useRoot } from '../data/root.ts'
import { useTreeData } from '../data/tree-data.ts'
import { errorNotice } from '../ui/notices.ts'
import { ACCESS_LABELS, formatDate, formatNumber, STATUS_LABELS, summaryOf, useTrees } from '../data/trees.ts'

const { put, remove } = useTrees()
const router = useRouter()
const toast = useToast()
const treeId = Number(useRoute().params.treeId)
const tree = computed(() => summaryOf(treeId))
const mayEdit = computed(() => tree.value !== undefined && canEdit(tree.value.access))
const owns = computed(() => tree.value !== undefined && isOwner(tree.value.access))

const { tree: treeData, error: dataError, reload } = useTreeData(() => treeId)

const { ancestors } = useAncestorFilter(() => treeId)
const progress = computed(() => (treeData.value && ancestors.value ? ancestorProgress(treeData.value, ancestors.value) : undefined))
const root = computed(() => (tree.value?.root ? treeData.value?.personOf.get(tree.value.root.id) : undefined))

const report = ref<Report | null>()
const isEditing = ref(false)
const isDeleting = ref(false)
const isRemoving = ref(false)
const isPickingRoot = ref(false)

const fail = (error: unknown) => toast.add(errorNotice(error))

watch(() => tree.value?.import?.importedAt, async (importedAt) => {
  if (importedAt === undefined || !owns.value) return
  try {
    report.value = await api.readReport(treeId)
  } catch (error) {
    fail(error)
  }
}, { immediate: true })

/** Rempli à la main depuis le début : il n'a pas de rapport d'import. */
const isHandmade = computed(() => owns.value && tree.value?.import?.fileName === '')
const isEmpty = computed(() => tree.value !== undefined && (!tree.value.import || tree.value.import.individuals === 0))

const counters = computed(() => {
  const current = tree.value?.import
  if (!current) return []
  return [
    { label: 'Individus', value: current.individuals },
    { label: 'Familles', value: current.families },
    { label: 'Sources', value: current.sources },
    { label: 'Médias', value: current.media },
  ]
})

const only = (isShown: unknown, action: MenuAction) => (isShown ? [action] : [])
/** Tout ce qui se fait sur l'arbre entier. */
const actions = computed<ActionGroup[]>(() => {
  const summary = tree.value
  if (!summary) return []
  const { access } = summary
  const isFilled = summary.import !== undefined && !isEmpty.value
  const params = { treeId }
  return [
    { title: 'Donner', actions: [
      ...only(owns.value, { label: 'Partager', icon: 'i-lucide-user-round-plus', to: { name: 'share', params } }),
      ...only(isFilled && access.canDownload, { label: 'Imprimer', icon: 'i-lucide-printer', to: { name: 'print', params } }),
      ...only(isFilled && access.canDownload, { label: owns.value ? 'Exporter' : access.branch ? 'Télécharger la branche' : 'Télécharger l’arbre', icon: 'i-lucide-download', to: { name: 'export', params } }),
    ] },
    { title: 'Compléter', actions: [
      ...only(isFilled && canModify(access), { label: 'Saisir un acte', icon: 'i-lucide-file-plus-2', to: { name: 'act-entry', params } }),
      ...only(isFilled && seesActs(access), { label: 'Voir les actes', icon: 'i-lucide-book-open-text', to: { name: 'acts', params } }),
      ...only(owns.value && summary.import && !summary.job, { label: 'Mettre à jour avec un fichier', icon: 'i-lucide-upload', to: { name: 'import', params } }),
      ...only(owns.value && isFilled, { label: 'Connecter Claude', icon: 'i-lucide-plug', to: { name: 'claude', query: { arbre: treeId } } }),
    ] },
    { title: 'Gérer', actions: [
      ...only(summary.import && canModify(access), { label: 'Historique', icon: 'i-lucide-history', to: { name: 'history', params } }),
      ...only(owns.value && summary.previous && !summary.job, { label: 'Revenir en arrière', icon: 'i-lucide-undo-2', to: { name: 'import', params } }),
      ...only(owns.value, { label: 'Nom et couleur', icon: 'i-lucide-pencil', onSelect: () => (isEditing.value = true) }),
      ...only(owns.value, { label: 'Supprimer l’arbre', icon: 'i-lucide-trash-2', isDanger: true, onSelect: () => (isDeleting.value = true) }),
    ] },
  ]
})
const hasActions = computed(() => actions.value.some((group) => group.actions.length > 0))

const explorer = computed(() => {
  const given = shortGiven(root.value?.given ?? '').split(' ')[0]
  return [
    { title: given ? `La famille ${ofPerson(given)}` : 'La famille', text: 'Parents, frères et sœurs, enfants', icon: 'i-lucide-network', to: { name: 'family', params: { treeId } } },
    { title: 'La roue', text: 'Les générations d’un coup d’œil', icon: 'i-lucide-chart-pie', to: { name: 'wheel', params: { treeId } } },
    { title: 'La carte', text: 'Où ils ont vécu', icon: 'i-lucide-map', to: { name: 'map', params: { treeId } } },
    ...(tree.value?.access.canDownload ? [{ title: 'Le livre de famille', text: 'À imprimer ou à offrir', icon: 'i-lucide-book-heart', to: { name: 'print', params: { treeId }, query: { document: 'livre', ...(root.value && { personne: root.value.id }) } } }] : []),
  ]
})

const statusItems = TREE_STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))
async function changeStatus(status: TreeStatus) {
  try {
    put(await api.updateTree(treeId, { status }))
  } catch (error) {
    fail(error)
  }
}

const { chooseRoot: saveRoot } = useRoot(treeId)
async function chooseRoot(person: { id: number }) {
  if (await saveRoot(person)) isPickingRoot.value = false
}

async function removeTree() {
  isRemoving.value = true
  try {
    await api.deleteTree(treeId)
    const name = tree.value?.name
    await router.push({ name: 'home' })
    remove(treeId)
    toast.add({ title: `L’arbre « ${name} » est supprimé`, icon: 'i-lucide-check' })
  } catch (error) {
    fail(error)
  } finally {
    isRemoving.value = false
    isDeleting.value = false
  }
}
</script>

<template>
  <MissingTree v-if="!tree" />
  <UContainer v-else as="main" class="flex-1 space-y-7 pt-5 pb-10 sm:py-8">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <TreeDot :color="tree.color" />
          <h1 class="min-w-0 font-semibold break-words" :class="progress ? 'text-muted' : 'text-2xl text-highlighted'">{{ tree.name }}</h1>
          <UBadge v-if="!owns" variant="subtle">{{ ACCESS_LABELS[tree.access.role] }}</UBadge>
        </div>
        <AncestorProgress v-if="progress" :progress="progress" class="mt-1.5 max-w-2xl" />
      </div>
      <ActionMenu v-if="hasActions" title="Gérer l’arbre" :groups="actions">
        <UButton class="h-11 min-w-11 shrink-0 justify-center rounded-xl" color="neutral" variant="outline" icon="i-lucide-settings-2" aria-label="Gérer l’arbre"><span class="max-sm:hidden">Gérer l’arbre</span></UButton>
      </ActionMenu>
    </div>

    <p v-if="!owns" class="max-w-prose text-muted">
      {{ tree.access.branch ? 'Une branche de cet arbre est partagée avec toi.' : 'Cet arbre est partagé avec toi.' }}
      <template v-if="tree.access.branch">Le reste n’y est pas : un parent, un frère ou une sœur qui manque ici est peut-être connu du propriétaire.{{ ' ' }}</template>
      <template v-if="canModify(tree.access)">Tu peux tout consulter, modifier les fiches, ajouter des proches, choisir l’individu racine et ignorer une information introuvable. Tes changements sont gardés dans l’<RouterLink :to="{ name: 'history', params: { treeId } }" class="text-primary underline underline-offset-4">historique</RouterLink>.</template>
      <template v-else-if="canPropose(tree.access)">Tu peux tout consulter et proposer des changements depuis une fiche : une personne, une date, un métier, une note, une source. Ils entrent dans l’arbre une fois validés. Tu les retrouves dans <RouterLink :to="{ name: 'proposals', params: { treeId } }" class="text-primary underline underline-offset-4">Tes propositions</RouterLink>.</template>
      <template v-else-if="mayEdit">Tu peux tout consulter, choisir l’individu racine et ignorer une information introuvable.</template>
      <template v-else>Tu peux tout consulter, sans rien modifier.</template>
      <template v-if="!tree.access.seesLiving">{{ ' ' }}Les informations des personnes vivantes sont masquées.</template>
    </p>

    <section v-if="tree.job" class="flex flex-wrap items-center gap-4 rounded-xl bg-default p-5 ring ring-default">
      <JobProgress v-if="tree.job.state === 'queued' || tree.job.state === 'running'" :job="tree.job" class="flex-1" />
      <p v-else class="flex-1 text-default">
        {{ tree.job.state === 'confirm' ? 'Un nouveau fichier attend ta confirmation.' : 'Le dernier fichier envoyé a été refusé.' }}
      </p>
      <UButton color="neutral" variant="subtle" :to="{ name: 'import', params: { treeId } }">Voir l’import</UButton>
    </section>

    <section v-if="isEmpty && !tree.job" class="rounded-xl bg-default p-8 text-center ring ring-default">
      <h2 class="text-lg font-semibold text-highlighted">{{ tree.access.branch ? 'Cette branche n’est plus disponible' : 'Cet arbre est vide' }}</h2>
      <p class="mt-1 text-muted">{{ owns ? 'Importe un fichier GEDCOM ou GDZ, ou commence par une personne.' : tree.access.branch ? 'La personne d’où elle part n’est plus dans l’arbre. Demande au propriétaire d’en choisir une autre.' : 'Son propriétaire ne l’a pas encore rempli.' }}</p>
      <div v-if="owns" class="mt-5 flex flex-wrap justify-center gap-2">
        <UButton size="lg" icon="i-lucide-upload" :to="{ name: 'import', params: { treeId } }">Importer un fichier</UButton>
        <StartTree :tree-id="treeId" />
      </div>
    </section>

    <template v-if="tree.import && !isEmpty">
      <div class="grid items-start gap-x-8 gap-y-7 lg:grid-cols-2">
        <div class="flex flex-col gap-7">
          <section aria-labelledby="root-title">
            <div class="mb-1.5 flex min-h-8 items-center justify-between gap-4">
              <h2 id="root-title" class="text-lg font-bold tracking-tight text-highlighted">{{ tree.access.branch ? 'La branche part de' : 'Individu racine (Sosa 1)' }}</h2>
              <UButton v-if="mayEdit && tree.root" class="-mr-2.5 shrink-0" color="neutral" variant="ghost" @click="isPickingRoot = !isPickingRoot">{{ isPickingRoot ? 'Fermer' : 'Changer de racine' }}</UButton>
            </div>
            <UAlert v-if="dataError && !treeData" color="error" variant="subtle" :description="dataError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
            <div v-if="tree.root" class="min-h-17.5 rounded-xl bg-default p-1.5 ring ring-default"><PersonCard v-if="root" :tree-id="treeId" :person="root" /></div>
            <p v-else-if="!mayEdit" class="text-default">Aucune personne n’est encore choisie.</p>
            <p v-else class="max-w-prose text-default">
              Choisis la personne dont tu remontes l’ascendance, toi par exemple. Tu pourras en changer.
              Pour seulement ouvrir une fiche, va dans <RouterLink :to="{ name: 'people', params: { treeId } }" class="font-medium text-primary underline underline-offset-4">Personnes</RouterLink>.
            </p>
            <PersonPicker v-if="mayEdit && (!tree.root || isPickingRoot)" :key="tree.import.importedAt" class="mt-4" :tree-id="treeId" @choose="chooseRoot" />
          </section>

          <OnThisDay v-if="treeData && ancestors" :tree="treeData" :ancestors="ancestors" />

          <section v-if="tree.root" aria-labelledby="explore-title" class="max-md:hidden">
            <h2 id="explore-title" class="mb-2.5 text-lg font-bold tracking-tight text-highlighted">Explorer</h2>
            <ul class="grid grid-cols-2 gap-3">
              <li v-for="one in explorer" :key="one.title">
                <RouterLink :to="one.to" class="block h-full rounded-xl bg-default p-4 ring ring-default hover:ring-primary focus-visible:outline-2 focus-visible:outline-primary">
                  <UIcon :name="one.icon" class="size-6 text-primary" />
                  <span class="mt-2 block font-semibold text-highlighted">{{ one.title }}</span>
                  <span class="block text-sm text-muted">{{ one.text }}</span>
                </RouterLink>
              </li>
            </ul>
          </section>
        </div>

        <div class="flex flex-col gap-7 empty:hidden">
          <ToDoList :summary="tree" />
          <NextActs v-if="tree.root" :tree-id="treeId" />
        </div>
      </div>

      <section aria-labelledby="about-title" class="space-y-5">
        <div class="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id="about-title" class="text-lg font-bold tracking-tight text-highlighted">L’arbre</h2>
          <USelect v-if="owns" :model-value="tree.status" :items="statusItems" class="w-32" aria-label="État de l’arbre" @update:model-value="changeStatus($event as TreeStatus)" />
        </div>
        <dl class="grid grid-cols-4 rounded-xl bg-default py-3.5 ring ring-default">
          <div v-for="counter in counters" :key="counter.label" class="flex min-w-0 flex-col-reverse px-1 text-center">
            <dt class="truncate text-xs text-muted sm:text-sm">{{ counter.label }}</dt>
            <dd class="text-lg font-bold text-highlighted tabular-nums sm:text-2xl">{{ formatNumber(counter.value) }}</dd>
          </div>
        </dl>
        <!-- Ouvert après un premier import, le temps de choisir la racine. -->
        <details v-if="owns" :open="!tree.root && !isHandmade" class="group rounded-xl bg-default px-4 ring ring-default">
          <summary class="flex min-h-13 cursor-pointer list-none items-center justify-between gap-4 py-2 focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <span>
              <h3 class="font-semibold text-highlighted">{{ isHandmade ? 'Commencé dans l’appli' : 'Rapport d’import' }}</h3>
              <span class="block text-sm text-muted">{{ formatDate(tree.import.importedAt) }}</span>
            </span>
            <UIcon v-if="!isHandmade" name="i-lucide-chevron-down" class="size-4.5 shrink-0 text-dimmed transition-transform group-open:rotate-180" />
          </summary>
          <ImportReport v-if="report && !isHandmade" :report="report" class="pb-4" />
        </details>
      </section>
    </template>

    <TreeForm v-model:open="isEditing" :tree="tree" />
    <UModal v-model:open="isDeleting" :title="`Supprimer « ${tree.name} » ?`" description="Cette action ne peut pas être annulée.">
      <template #body>
        <p class="text-default">
          L’arbre, ses images et ses fichiers d’origine seront effacés de l’appli. Tes autres arbres ne changent pas,
          et le fichier que tu avais choisi reste sur ton ordinateur.
        </p>
        <p class="mt-3 text-sm text-muted">
          Les copies de secours déjà faites avant un import gardent ses données. Elles s’effacent au fil des suivantes.
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="isDeleting = false">Annuler</UButton>
          <UButton color="error" :loading="isRemoving" @click="removeTree">Supprimer l’arbre</UButton>
        </div>
      </template>
    </UModal>
  </UContainer>
</template>
