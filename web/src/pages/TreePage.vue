<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { canEdit, canModify, canPropose, isOwner, seesActs } from '../../../core/sharing.ts'
import { TREE_STATUSES, type ImportReport as Report, type TreeStatus } from '../../../core/trees.ts'
import { api } from '../api.ts'
import CheckSummary from '../components/CheckSummary.vue'
import DuplicateSummary from '../components/DuplicateSummary.vue'
import ImportReport from '../components/ImportReport.vue'
import JobProgress from '../components/JobProgress.vue'
import LinkSummary from '../components/LinkSummary.vue'
import MissingTree from '../components/MissingTree.vue'
import NextActs from '../components/NextActs.vue'
import PersonPicker from '../components/PersonPicker.vue'
import PersonSheet from '../components/PersonSheet.vue'
import StartTree from '../components/StartTree.vue'
import TreeDot from '../components/TreeDot.vue'
import TreeForm from '../components/TreeForm.vue'
import { useRoot } from '../root.ts'
import { useTreeData } from '../tree-data.ts'
import { ACCESS_LABELS, formatDate, formatNumber, messageOf, plural, STATUS_LABELS, useTrees } from '../trees.ts'

const { trees, put, remove } = useTrees()
const router = useRouter()
const toast = useToast()
const treeId = Number(useRoute().params.treeId)
const tree = computed(() => trees.value.find(({ id }) => id === treeId))
const mayEdit = computed(() => tree.value !== undefined && canEdit(tree.value.access))
const owns = computed(() => tree.value !== undefined && isOwner(tree.value.access))

const { tree: treeData, error: dataError, reload } = useTreeData(() => treeId)

const report = ref<Report | null>()
const isEditing = ref(false)
const isDeleting = ref(false)
const isRemoving = ref(false)
const isPickingRoot = ref(false)

const fail = (error: unknown) => toast.add({ title: messageOf(error), color: 'error', icon: 'i-lucide-triangle-alert' })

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
  <UContainer v-else as="main" class="flex-1 space-y-8 py-10">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
      <TreeDot :color="tree.color" class="size-4!" />
      <h1 class="min-w-0 text-2xl font-semibold tracking-tight break-words text-highlighted sm:text-3xl">{{ tree.name }}</h1>
      <template v-if="!owns">
        <UBadge variant="subtle" size="lg">{{ ACCESS_LABELS[tree.access.role] }}</UBadge>
        <div v-if="tree.access.canDownload && tree.import && !isEmpty" class="flex flex-wrap gap-2 sm:ml-auto">
          <UButton color="neutral" variant="subtle" icon="i-lucide-printer" :to="{ name: 'print', params: { treeId } }">Imprimer</UButton>
          <UButton color="neutral" variant="subtle" icon="i-lucide-download" :to="{ name: 'export', params: { treeId } }">{{ tree.access.branch ? 'Télécharger la branche' : 'Télécharger l’arbre' }}</UButton>
        </div>
      </template>
      <div v-else class="flex flex-wrap items-center gap-2 sm:ml-auto">
        <USelect :model-value="tree.status" :items="statusItems" class="w-32" aria-label="État de l’arbre" @update:model-value="changeStatus($event as TreeStatus)" />
        <UButton color="neutral" variant="subtle" icon="i-lucide-user-round-plus" :to="{ name: 'share', params: { treeId } }">Partager</UButton>
        <UButton v-if="tree.import" color="neutral" variant="subtle" icon="i-lucide-history" :to="{ name: 'history', params: { treeId } }">Historique</UButton>
        <UButton v-if="tree.import && !isEmpty" color="neutral" variant="subtle" icon="i-lucide-download" :to="{ name: 'export', params: { treeId } }">Exporter</UButton>
        <UButton v-if="tree.import && !isEmpty" color="neutral" variant="subtle" icon="i-lucide-printer" :to="{ name: 'print', params: { treeId } }">Imprimer</UButton>
        <UButton v-if="tree.import && !isEmpty" color="neutral" variant="subtle" icon="i-lucide-plug" :to="{ name: 'claude', query: { arbre: treeId } }">Connecter Claude</UButton>
        <UButton color="neutral" variant="subtle" icon="i-lucide-pencil" @click="isEditing = true">Modifier</UButton>
        <UButton color="error" variant="ghost" icon="i-lucide-trash-2" @click="isDeleting = true">Supprimer</UButton>
      </div>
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

    <section v-if="tree.job" class="flex flex-wrap items-center gap-4 rounded-xl p-5 ring ring-default">
      <JobProgress v-if="tree.job.state === 'queued' || tree.job.state === 'running'" :job="tree.job" class="flex-1" />
      <p v-else class="flex-1 text-default">
        {{ tree.job.state === 'confirm' ? 'Un nouveau fichier attend ta confirmation.' : 'Le dernier fichier envoyé a été refusé.' }}
      </p>
      <UButton color="neutral" variant="subtle" :to="{ name: 'import', params: { treeId } }">Voir l’import</UButton>
    </section>

    <section v-if="isEmpty && !tree.job" class="rounded-xl p-8 text-center ring ring-default">
      <h2 class="text-lg font-semibold text-highlighted">{{ tree.access.branch ? 'Cette branche n’est plus disponible' : 'Cet arbre est vide' }}</h2>
      <p class="mt-1 text-muted">{{ owns ? 'Importe un fichier GEDCOM ou GDZ, ou commence par une personne.' : tree.access.branch ? 'La personne d’où elle part n’est plus dans l’arbre. Demande au propriétaire d’en choisir une autre.' : 'Son propriétaire ne l’a pas encore rempli.' }}</p>
      <div v-if="owns" class="mt-5 flex flex-wrap justify-center gap-2">
        <UButton size="lg" icon="i-lucide-upload" :to="{ name: 'import', params: { treeId } }">Importer un fichier</UButton>
        <StartTree :tree-id="treeId" />
      </div>
    </section>

    <template v-if="tree.import && !isEmpty">
      <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div v-for="counter in counters" :key="counter.label" class="flex flex-col-reverse rounded-xl p-5 ring ring-default">
          <dt class="text-sm text-muted">{{ counter.label }}</dt>
          <dd class="text-3xl font-semibold tracking-tight text-highlighted tabular-nums">{{ formatNumber(counter.value) }}</dd>
        </div>
      </dl>

      <section v-if="tree.proposals > 0" aria-labelledby="proposals-title" class="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-primary/5 p-5 ring ring-primary/40">
        <div class="min-w-0 flex-1 basis-64">
          <h2 id="proposals-title" class="text-lg font-semibold text-highlighted">{{ canPropose(tree.access) ? 'Tes propositions' : 'Propositions' }}</h2>
          <p class="text-default">{{ plural(tree.proposals, 'proposition attend', 'propositions attendent') }} {{ canPropose(tree.access) ? 'd’être validées. Tu peux encore les modifier.' : 'ta décision. Rien n’est encore dans l’arbre.' }}</p>
        </div>
        <UButton icon="i-lucide-list-checks" :to="{ name: 'proposals', params: { treeId } }">Voir les propositions</UButton>
      </section>

      <NextActs v-if="tree.root" :tree-id="treeId" />

      <CheckSummary :tree-id="treeId" />

      <DuplicateSummary :tree-id="treeId" />

      <LinkSummary :tree-id="treeId" />

      <section v-if="seesActs(tree.access)" aria-labelledby="acts-title" class="flex flex-wrap items-center justify-between gap-4 rounded-xl p-5 ring ring-default">
        <div class="min-w-0 flex-1 basis-64">
          <h2 id="acts-title" class="text-lg font-semibold text-highlighted">Actes et sources</h2>
          <p class="text-muted">{{ canModify(tree.access) ? 'Saisis un acte, ou dépose des images à rattacher plus tard.' : 'Les actes de cet arbre, leurs images et leurs transcriptions.' }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton icon="i-lucide-book-open-text" :to="{ name: 'acts', params: { treeId } }">Voir les actes</UButton>
          <UButton v-if="canModify(tree.access)" color="neutral" variant="subtle" icon="i-lucide-file-plus-2" :to="{ name: 'act-entry', params: { treeId } }">Saisir un acte</UButton>
          <UButton color="neutral" variant="subtle" icon="i-lucide-file-search" :to="{ name: 'missing-acts', params: { treeId } }">Actes manquants</UButton>
        </div>
      </section>

      <section aria-labelledby="root-title" class="rounded-xl p-5 ring" :class="tree.root || !mayEdit ? 'ring-default' : 'bg-primary/5 ring-primary/40'">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="root-title" class="text-sm text-muted">{{ tree.access.branch ? 'La branche part de' : 'Individu racine (Sosa 1)' }}</h2>
            <p v-if="tree.root" class="text-lg font-semibold text-highlighted">
              <RouterLink :to="{ name: 'person', params: { treeId, personId: tree.root.id } }" class="rounded-sm hover:text-primary hover:underline">{{ tree.root.name }}</RouterLink> <span class="ml-1 text-base font-normal text-muted tabular-nums">{{ tree.root.life }}</span>
            </p>
            <p v-else-if="!mayEdit" class="max-w-prose text-default">Aucune personne n’est encore choisie.</p>
            <p v-else class="max-w-prose text-default">
              Choisis la personne dont tu remontes l’ascendance, toi par exemple. Tu pourras en changer.
              Pour seulement ouvrir une fiche, va dans <RouterLink :to="{ name: 'people', params: { treeId } }" class="font-medium text-primary underline underline-offset-4">Personnes</RouterLink>.
            </p>
          </div>
          <div v-if="tree.root" class="flex flex-wrap gap-2">
            <UButton icon="i-lucide-user-round" :to="{ name: 'person', params: { treeId, personId: tree.root.id } }">Ouvrir la fiche</UButton>
            <UButton v-if="mayEdit" color="neutral" variant="subtle" @click="isPickingRoot = !isPickingRoot">
              {{ isPickingRoot ? 'Fermer' : 'Changer de racine' }}
            </UButton>
          </div>
        </div>
        <PersonPicker v-if="mayEdit && (!tree.root || isPickingRoot)" :key="tree.import.importedAt" class="mt-4" :tree-id="treeId" @choose="chooseRoot" />
        <UAlert v-if="dataError && !treeData" class="mt-4" color="error" variant="subtle" :description="dataError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
        <PersonSheet v-else-if="tree.root && treeData?.personOf.has(tree.root.id)" class="mt-6 border-t border-default pt-6" :tree="treeData" :person-id="tree.root.id" />
      </section>

      <section v-if="owns" aria-labelledby="report-title" class="space-y-5 rounded-xl p-5 ring ring-default">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 id="report-title" class="text-lg font-semibold text-highlighted">{{ isHandmade ? 'Commencé dans l’appli' : 'Rapport d’import' }}</h2>
            <p class="text-sm text-muted">{{ formatDate(tree.import.importedAt) }}</p>
          </div>
          <div v-if="!tree.job" class="flex flex-wrap gap-2">
            <UButton v-if="tree.previous" color="neutral" variant="ghost" icon="i-lucide-undo-2" :to="{ name: 'import', params: { treeId } }">Revenir en arrière</UButton>
            <UButton color="neutral" variant="subtle" icon="i-lucide-upload" :to="{ name: 'import', params: { treeId } }">Mettre à jour avec un fichier</UButton>
          </div>
        </div>
        <ImportReport v-if="report && !isHandmade" :report="report" />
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
