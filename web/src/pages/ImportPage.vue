<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isOwner } from '../../../core/sharing/sharing.ts'
import { MERGE_KINDS, type ImportAnswers, type ImportChoices, type ImportQuestion } from '../../../core/tree/trees.ts'
import { api, uploadTree } from '../api.ts'
import JobProgress from '../components/tree/JobProgress.vue'
import MergeSection from '../components/merge/MergeSection.vue'
import MissingTree from '../components/research/MissingTree.vue'
import ReturnToPrevious from '../components/drawing/ReturnToPrevious.vue'
import StartTree from '../components/tree/StartTree.vue'
import TreeDot from '../components/tree/TreeDot.vue'
import { formatNumber, messageOf, plural, summaryOf, useTrees } from '../data/trees.ts'

const { put, refresh } = useTrees()
const router = useRouter()
const toast = useToast()
const treeId = Number(useRoute().params.treeId)
const tree = computed(() => summaryOf(treeId))
const job = computed(() => tree.value?.job)

const file = ref<File | null>(null)
const uploading = ref<{ fileName: string; ratio: number }>()
const isWaiting = ref(false)
const error = ref('')
const answers = ref<Record<string, string>>({})
/** Réponse « aucune de ces personnes ». Une clé de personne contient toujours un « # ». */
const NOBODY = 'aucune'
const choices = ref<ImportChoices>({})
/** Vrai pendant un retour à l'état d'avant. */
const isReturning = ref(false)

watch(file, async (chosen) => {
  if (!chosen) return
  file.value = null
  error.value = ''
  answers.value = {}
  choices.value = {}
  isReturning.value = false
  uploading.value = { fileName: chosen.name, ratio: 0 }
  try {
    put(await uploadTree(treeId, chosen, (ratio) => {
      if (uploading.value) uploading.value.ratio = ratio
    }))
  } catch (cause) {
    error.value = messageOf(cause)
    await refresh()
  } finally {
    uploading.value = undefined
  }
})

// L'import est fini quand la date de l'arbre en place change.
watch(() => tree.value?.import?.importedAt, (now, before) => {
  if (now === undefined || !isReady.value) return
  // Un arbre commencé sans fichier ouvre déjà la vue famille.
  if (now !== before && (isReturning.value || tree.value?.import?.fileName !== '')) {
    toast.add({ title: isReturning.value ? 'L’arbre est revenu à son état d’avant' : 'Import terminé', icon: 'i-lucide-check', color: 'success' })
    router.push({ name: 'tree', params: { treeId } })
  }
})
/** Faux tant que la première lecture de la liste n'est pas arrivée. */
const isReady = ref(tree.value !== undefined)
watch(tree, () => {
  isReady.value = true
}, { flush: 'post' })

const preview = computed(() => (job.value?.state === 'confirm' ? job.value.preview : undefined))
const rows = computed(() => {
  const { before, after } = preview.value ?? {}
  if (!before || !after) return []
  return [
    { label: 'Individus', before: before.individuals, after: after.individuals },
    { label: 'Familles', before: before.families, after: after.families },
    { label: 'Sources', before: before.sources, after: after.sources },
    { label: 'Médias', before: before.media, after: after.media },
  ]
})
const asked = computed(() => preview.value?.questions.filter(({ candidates }) => candidates.length > 0) ?? [])
const lostRoot = computed(() => preview.value?.questions.find(({ isRoot, candidates }) => isRoot && candidates.length === 0))
const stored = ({ answer }: ImportQuestion) => (answer === null ? NOBODY : answer)
watch(asked, (list) => {
  for (const question of list) {
    const answer = stored(question)
    if (answer !== undefined) answers.value[question.person.id] ??= answer
  }
}, { immediate: true })
const unanswered = computed(() => asked.value.some(({ person }) => !answers.value[person.id]))
/** Vrai si la comparaison affichée ne tient pas encore compte de ces réponses. */
const isStale = computed(() => asked.value.some((question) => stored(question) === undefined || answers.value[question.person.id] !== stored(question)))
const hasChoices = computed(() => Object.keys(choices.value).length > 0)
const kinds = computed(() => MERGE_KINDS.filter((kind) => (preview.value?.points[kind] ?? 0) > 0))

const introOf = ({ isRoot, hasPhotos, isEdited, isMarked }: ImportQuestion) =>
  (isRoot ? 'La racine de l’arbre est' : hasPhotos ? 'Tu as ajouté des photos à' : isEdited ? 'Tu as ajouté ou modifié' : isMarked ? 'Tu as ignoré des informations pour' : 'Ton journal ou une énigme cite')
/** Ce qui arrive si la personne n'est aucune de celles du fichier. */
const nobodyNote = ({ isEdited, hasPhotos }: ImportQuestion) => (isEdited || hasPhotos ? 'Sa fiche reste dans l’arbre, à côté des personnes du fichier.' : 'Tu décideras ensuite si sa fiche reste dans l’arbre.')

async function act(action: () => Promise<unknown>) {
  isWaiting.value = true
  error.value = ''
  try {
    await action()
  } catch (cause) {
    error.value = messageOf(cause)
    await refresh()
  } finally {
    isWaiting.value = false
  }
}
const chosen = (): ImportAnswers => Object.fromEntries(Object.entries(answers.value).map(([id, answer]) => [id, answer === NOBODY ? null : answer]))
const compareAgain = () => act(async () => put(await api.answerImport(treeId, chosen())))
const confirm = () => act(async () => put(await api.confirmImport(treeId, chosen(), choices.value)))
const cancel = () => act(async () => put(await api.cancelImport(treeId)))
</script>

<template>
  <MissingTree v-if="!tree" />
  <UContainer v-else-if="!isOwner(tree.access)" as="main" class="flex-1 py-16 text-center">
    <h1 class="text-2xl font-semibold text-highlighted">Seul le propriétaire importe un fichier</h1>
    <UButton class="mt-6" color="neutral" variant="subtle" :to="{ name: 'tree', params: { treeId } }">Voir l’arbre</UButton>
  </UContainer>
  <UContainer v-else as="main" class="flex-1 py-10">
    <div class="mx-auto max-w-2xl space-y-6">
      <div>
        <p class="flex items-center gap-2 text-sm text-muted"><TreeDot :color="tree.color" /> {{ tree.name }}</p>
        <h1 class="mt-1 text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">
          {{ tree.import ? 'Mettre l’arbre à jour' : 'Importer un fichier' }}
        </h1>
      </div>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />

      <section v-if="uploading" class="rounded-xl bg-default p-6 ring ring-default" aria-live="polite">
        <p class="mb-4 truncate font-medium text-highlighted">{{ uploading.fileName }}</p>
        <JobProgress :job="{ fileName: uploading.fileName, state: 'running', step: 'receiving' }" :upload-ratio="uploading.ratio" />
      </section>

      <section v-else-if="job?.state === 'queued' || job?.state === 'running'" class="space-y-5 rounded-xl bg-default p-6 ring ring-default" aria-live="polite">
        <p class="truncate font-medium text-highlighted">{{ job.fileName }}</p>
        <JobProgress :job="job" />
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-sm text-muted">Tu peux continuer à utiliser l’appli pendant ce temps.</p>
          <UButton color="neutral" variant="ghost" :loading="isWaiting" @click="cancel">Annuler l’import</UButton>
        </div>
      </section>

      <div v-else-if="job?.state === 'confirm' && preview" class="space-y-6">
        <section class="space-y-5 rounded-xl bg-default p-5 ring ring-default sm:p-6" aria-labelledby="compare-title">
          <div>
            <h2 id="compare-title" class="text-lg font-semibold text-highlighted">Ce que ce fichier change</h2>
            <p class="mt-1 truncate text-sm text-muted">{{ job.fileName }}</p>
          </div>
          <template v-if="!isStale">
            <table class="w-full text-sm">
              <thead class="text-left text-muted">
                <tr><th class="py-2 font-normal"><span class="sr-only">Élément</span></th><th class="py-2 text-right font-normal">Aujourd’hui</th><th class="py-2 text-right font-normal">Après l’import</th></tr>
              </thead>
              <tbody class="divide-y divide-default border-y border-default tabular-nums">
                <tr v-for="row in rows" :key="row.label">
                  <th class="py-2 text-left font-normal text-default">{{ row.label }}</th>
                  <td class="py-2 text-right text-muted">{{ formatNumber(row.before) }}</td>
                  <td class="py-2 text-right font-medium text-highlighted">{{ formatNumber(row.after) }}</td>
                </tr>
              </tbody>
            </table>
            <p class="text-sm text-default">
              {{ plural(preview.counts.kept, 'personne retrouvée', 'personnes retrouvées') }},
              {{ plural(preview.counts.added, 'nouvelle') }}, {{ plural(preview.counts.removed, 'disparue') }}.
              <template v-if="hasChoices">Ces nombres ne tiennent pas compte des choix que tu viens de faire.</template>
            </p>
            <UAlert v-if="kinds.length === 0" color="info" variant="subtle" icon="i-lucide-info" :description="preview.isSameFile ? 'C’est exactement le fichier déjà en place : rien ne changera.' : 'Ce fichier dit la même chose que l’arbre : aucune information ne changera.'" />
            <UAlert
              v-if="preview.edited > 0" color="success" variant="subtle" icon="i-lucide-shield-check"
              :title="`${plural(preview.edited, 'fiche modifiée', 'fiches modifiées')} dans l’appli`" description="Tes modifications sont gardées, comme les photos et les actes ajoutés. Une seule exception : là où tu choisis le fichier."
            />
          </template>
          <p v-else class="text-default">Avant de comparer, l’appli a besoin de ton aide pour {{ asked.length < 2 ? 'une personne' : `${asked.length} personnes` }}.</p>
        </section>

        <fieldset v-for="question in asked" :key="question.person.id" class="space-y-3 rounded-xl bg-warning/10 p-5">
          <legend class="sr-only">Retrouver {{ question.person.name }}</legend>
          <p class="text-default">
            {{ introOf(question) }} <strong>{{ question.person.name }}</strong> <span class="text-muted">{{ question.person.life }}</span>. Qui est-ce dans le nouveau fichier ?
          </p>
          <URadioGroup
            v-model="answers[question.person.id]"
            :items="[
              ...question.candidates.map(({ key, name, life, sameXref }) => ({
                value: key,
                label: `${name} ${life}`.trim(),
                ...(sameXref && { description: 'Même identifiant dans le fichier' }),
              })),
              { value: NOBODY, label: 'Aucune de ces personnes', description: nobodyNote(question) },
            ]"
          />
        </fieldset>

        <template v-if="!isStale">
          <UAlert
            v-if="lostRoot" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="`La racine, ${lostRoot.person.name}, n’est pas dans ce fichier`"
            description="Vérifie que c’est le bon fichier. Si elle est retirée, tu choisiras une nouvelle racine après l’import."
          />
          <MergeSection v-for="kind in kinds" :key="kind" v-model:choices="choices" :tree-id="treeId" :kind="kind" :total="preview.points[kind]" />
        </template>

        <div class="space-y-3">
          <p class="text-sm text-muted">Rien n’est encore enregistré. Après l’import, tu pourras revenir à l’arbre d’aujourd’hui.</p>
          <div class="flex flex-wrap justify-end gap-2">
            <UButton color="neutral" variant="ghost" :disabled="isWaiting" @click="cancel">Garder l’arbre actuel</UButton>
            <UButton v-if="isStale" :loading="isWaiting" :disabled="unanswered" @click="compareAgain">Continuer</UButton>
            <UButton v-else :loading="isWaiting" @click="confirm">Mettre l’arbre à jour</UButton>
          </div>
        </div>
      </div>

      <template v-else>
        <UAlert
          v-if="job?.state === 'failed'"
          color="error"
          variant="subtle"
          icon="i-lucide-file-x-2"
          :title="`${job.fileName} n’a pas été importé`"
          :description="`${job.message} L’arbre n’a pas changé.`"
        />
        <UFileUpload
          v-model="file"
          icon="i-lucide-file-up"
          label="Dépose ton fichier ici, ou clique pour le choisir"
          description="GEDCOM (.ged) 5.5.1 ou 7, ou GDZ avec ses images. 2 Go au plus."
          class="min-h-56 w-full"
          data-testid="file"
        />
        <p class="text-sm text-muted">
          {{ tree.import
            ? 'Le fichier est comparé à l’arbre, et tu choisis ce que tu prends. Tes modifications, tes photos et tes actes sont gardés. Rien n’est enregistré sans ta confirmation.'
            : 'Le fichier reste dans l’appli. Il n’est envoyé à aucun service extérieur.' }}
        </p>
        <ReturnToPrevious v-if="tree.previous" :tree-id="treeId" :previous="tree.previous" @start="isReturning = true" />
        <div v-if="!tree.import" class="flex flex-wrap items-center justify-between gap-3 border-t border-default pt-6">
          <p class="text-default">Pas de fichier ? Commence par une personne, puis ajoute ses proches.</p>
          <StartTree :tree-id="treeId" />
        </div>
      </template>
    </div>
  </UContainer>
</template>
