<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isOwner } from '../../../core/sharing.ts'
import type { ImportAnswers, ImportQuestion } from '../../../core/trees.ts'
import { api, uploadTree } from '../api.ts'
import JobProgress from '../components/JobProgress.vue'
import MissingTree from '../components/MissingTree.vue'
import StartTree from '../components/StartTree.vue'
import TreeDot from '../components/TreeDot.vue'
import { formatNumber, messageOf, plural, useTrees } from '../trees.ts'

const { trees, put, refresh } = useTrees()
const router = useRouter()
const toast = useToast()
const treeId = Number(useRoute().params.treeId)
const tree = computed(() => trees.value.find(({ id }) => id === treeId))
const job = computed(() => tree.value?.job)

const file = ref<File | null>(null)
const uploading = ref<{ fileName: string; ratio: number }>()
const isWaiting = ref(false)
const error = ref('')
const answers = ref<Record<string, string>>({})
/** Réponse « aucune de ces personnes ». Une clé de personne contient toujours un « # ». */
const NOBODY = 'aucune'

watch(file, async (chosen) => {
  if (!chosen) return
  file.value = null
  error.value = ''
  answers.value = {}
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
  if (now !== before && tree.value?.import?.fileName !== '') {
    toast.add({ title: 'Import terminé', icon: 'i-lucide-check', color: 'success' })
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
const unanswered = computed(
  () => preview.value?.questions.some(({ person, candidates }) => candidates.length > 0 && !answers.value[person.id]) ?? false,
)

/** Ce que perd l'arbre si la personne n'est pas retrouvée. */
const lossOf = ({ isRoot, isMarked, hasPhotos }: ImportQuestion) =>
  [isRoot && 'Tu choisiras une nouvelle racine après l’import.', isMarked && 'Ses informations ignorées seront de nouveau signalées.', hasPhotos && 'Les photos ajoutées à sa fiche disparaîtront.'].filter(Boolean).join(' ')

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
const confirm = () =>
  act(async () => {
    const chosen: ImportAnswers = Object.fromEntries(
      Object.entries(answers.value).map(([id, answer]) => [id, answer === NOBODY ? null : answer]),
    )
    put(await api.confirmImport(treeId, chosen))
  })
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
          {{ tree.import ? 'Remplacer le contenu de l’arbre' : 'Importer un fichier' }}
        </h1>
      </div>

      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />

      <section v-if="uploading" class="rounded-xl p-6 ring ring-default" aria-live="polite">
        <p class="mb-4 truncate font-medium text-highlighted">{{ uploading.fileName }}</p>
        <JobProgress :job="{ fileName: uploading.fileName, state: 'running', step: 'receiving' }" :upload-ratio="uploading.ratio" />
      </section>

      <section v-else-if="job?.state === 'queued' || job?.state === 'running'" class="space-y-5 rounded-xl p-6 ring ring-default" aria-live="polite">
        <p class="truncate font-medium text-highlighted">{{ job.fileName }}</p>
        <JobProgress :job="job" />
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p class="text-sm text-muted">Tu peux continuer à utiliser l’appli pendant ce temps.</p>
          <UButton color="neutral" variant="ghost" :loading="isWaiting" @click="cancel">Annuler l’import</UButton>
        </div>
      </section>

      <section v-else-if="job?.state === 'confirm' && preview" class="space-y-6 rounded-xl p-6 ring ring-default">
        <div>
          <h2 class="text-lg font-semibold text-highlighted">Remplacer l’arbre par ce fichier ?</h2>
          <p class="mt-1 truncate text-sm text-muted">{{ job.fileName }}</p>
        </div>
        <UAlert v-if="preview.isSameFile && preview.edited === 0" color="info" variant="subtle" icon="i-lucide-info" description="C’est exactement le fichier déjà en place : rien ne changera." />

        <UAlert
          v-if="preview.edited > 0" color="warning" variant="subtle" icon="i-lucide-triangle-alert"
          :title="`${plural(preview.edited, 'fiche modifiée', 'fiches modifiées')} dans l’appli`"
          description="Le contenu du fichier remplacera ces modifications. Elles resteront lisibles dans l’historique, mais ne pourront plus être reprises d’un clic. Les actes saisis restent, à rattacher de nouveau."
        />

        <table class="w-full text-sm">
          <thead class="text-left text-muted">
            <tr><th class="py-2 font-normal"><span class="sr-only">Élément</span></th><th class="py-2 text-right font-normal">En place</th><th class="py-2 text-right font-normal">Nouveau fichier</th></tr>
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
        </p>

        <template v-for="question in preview.questions" :key="question.person.id">
          <fieldset v-if="question.candidates.length > 0" class="space-y-3 rounded-lg bg-warning/10 p-4">
            <legend class="sr-only">Retrouver {{ question.person.name }}</legend>
            <p class="text-default">
              {{ question.isRoot ? 'La racine de l’arbre est' : question.hasPhotos ? 'Tu as ajouté des photos à' : 'Tu as ignoré des informations pour' }}
              <strong>{{ question.person.name }}</strong> <span class="text-muted">{{ question.person.life }}</span>.
              Qui est-ce dans le nouveau fichier ?
            </p>
            <URadioGroup
              v-model="answers[question.person.id]"
              :items="[
                ...question.candidates.map(({ key, name, life, sameXref }) => ({
                  value: key,
                  label: `${name} ${life}`.trim(),
                  ...(sameXref && { description: 'Même identifiant dans le fichier' }),
                })),
                { value: NOBODY, label: 'Aucune de ces personnes', description: lossOf(question) },
              ]"
            />
          </fieldset>
          <UAlert
            v-else
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="`${question.isRoot ? `La racine, ${question.person.name},` : question.person.name} n’est pas dans ce fichier`"
            :description="`${lossOf(question)} Vérifie que c’est le bon fichier.`"
          />
        </template>

        <p class="text-sm text-muted">Une copie de secours de la base est faite juste avant.</p>
        <div class="flex justify-end gap-2">
          <UButton color="neutral" variant="ghost" :disabled="isWaiting" @click="cancel">Garder l’arbre actuel</UButton>
          <UButton :loading="isWaiting" :disabled="unanswered" @click="confirm">Remplacer l’arbre</UButton>
        </div>
      </section>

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
            ? 'Rien n’est remplacé sans ta confirmation. Les modifications faites dans l’appli sont remplacées par le fichier. Les actes saisis restent dans « Actes et sources », à rattacher de nouveau. La racine et les informations ignorées sont conservées.'
            : 'Le fichier reste dans l’appli. Il n’est envoyé à aucun service extérieur.' }}
        </p>
        <div v-if="!tree.import" class="flex flex-wrap items-center justify-between gap-3 border-t border-default pt-6">
          <p class="text-default">Pas de fichier ? Commence par une personne, puis ajoute ses proches.</p>
          <StartTree :tree-id="treeId" />
        </div>
      </template>
    </div>
  </UContainer>
</template>
