<script setup lang="ts">
import { computed, ref, shallowRef, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_NAME } from '../../../core/app.ts'
import { isWebAddress, type ActFact, type ActFields } from '../../../core/edit/acts.ts'
import { formatDate } from '../../../core/dates/date-format.ts'
import { confidenceLabel } from '../../../core/text/labels.ts'
import { canModify, canPropose, seesActs } from '../../../core/sharing/sharing.ts'
import { useAct, useActs, type DraftImage } from '../data/acts.ts'
import { mediaUrl } from '../api.ts'
import ActFieldset from '../components/acts/ActFieldset.vue'
import ActImages from '../components/acts/ActImages.vue'
import ActPdf from '../components/acts/ActPdf.vue'
import ContributionEditor from '../components/proposals/ContributionEditor.vue'
import ImageAdder from '../components/acts/ImageAdder.vue'
import MediaList from '../components/acts/MediaList.vue'
import MissingTree from '../components/research/MissingTree.vue'
import NoteText from '../components/person/NoteText.vue'
import PersonLink from '../components/person/PersonLink.vue'
import { useEditing, type ContributionTarget } from '../data/editing.ts'
import { useTreeData } from '../data/tree-data.ts'
import { messageOf, plural, summaryOf } from '../data/trees.ts'

const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
/** Garde le dernier acte pendant que la page change. */
const actId = computed<number>((previous) => (route.name === 'act' ? Number(route.params.actId) : (previous ?? 0)))
const summary = computed(() => summaryOf(treeId))
const mayModify = computed(() => summary.value !== undefined && canModify(summary.value.access))
const mayPropose = computed(() => summary.value !== undefined && canPropose(summary.value.access))
const contribution = ref<ContributionTarget>()
const { tree } = useTreeData(() => treeId)
const { act, error, retry } = useAct(() => treeId, () => actId.value)
const { saveAct } = useEditing(() => treeId)

const isImage = ({ kind, state }: { kind: string; state: string }) => kind === 'image' && state === 'stored'
const images = computed(() => act.value?.media.filter(isImage).map((one) => ({ url: mediaUrl(treeId, one), title: one.title, recordId: one.recordId })) ?? [])
const isPdf = ({ kind, state }: { kind: string; state: string }) => kind === 'pdf' && state === 'stored'
const pdfs = computed(() => act.value?.media.filter(isPdf).map((one) => mediaUrl(treeId, one)) ?? [])
const documents = computed(() => act.value?.media.filter((one) => !isImage(one) && !isPdf(one)) ?? [])
/** Plusieurs lecteurs l'un sous l'autre ne suivent pas la page. */
const readers = computed(() => pdfs.value.length + (images.value.length > 0 ? 1 : 0))
const readerSize = computed(() => (readers.value === 1 ? 'h-[60vh] lg:sticky lg:top-32 lg:h-[calc(100dvh-10rem)] xl:top-22 xl:h-[calc(100dvh-7.5rem)]' : 'h-[60vh]'))
const title = computed(() => act.value?.fields.title || 'Acte sans titre')
const facts = computed(() => {
  if (!act.value) return []
  const { repository, callNumber, register, view } = act.value.fields
  return [{ label: 'Dépôt', value: repository }, { label: 'Cote', value: callNumber }, { label: 'Registre', value: register }, { label: 'Vue', value: view }].filter(({ value }) => value)
})
const detailOf = ({ date, place }: ActFact) => [date && formatDate(date), place].filter(Boolean).join(', ')
watchEffect(() => {
  if (route.name === 'act' && act.value) document.title = `${title.value} · ${APP_NAME}`
})

// Modifier et supprimer.
const isEditing = ref(false)
const isDeleting = ref(false)
const isSaving = ref(false)
const isPreparing = ref(false)
const problem = ref('')
const fields = ref<ActFields>()
const drafts = shallowRef<DraftImage[]>([])
const removed = ref<number[]>([])
const { list } = useActs(() => treeId, () => isEditing.value)
function edit() {
  fields.value = { ...act.value!.fields }
  drafts.value = []
  removed.value = []
  problem.value = ''
  isEditing.value = true
}
async function run(action: () => Promise<unknown>) {
  if (isSaving.value || !tree.value) return
  isSaving.value = true
  problem.value = ''
  try {
    await action()
  } catch (cause) {
    problem.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
const save = () => run(async () => {
  await saveAct(tree.value!, { kind: 'update', actId: actId.value, fields: fields.value!, removed: removed.value }, drafts.value.map(({ blob }) => blob), 'Acte enregistré')
  isEditing.value = false
})
const remove = () => run(async () => {
  await saveAct(tree.value!, { kind: 'delete', actId: actId.value }, [], 'Acte supprimé')
  isDeleting.value = false
  await router.replace({ name: 'acts', params: { treeId } })
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-8 py-8 sm:py-10">
    <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'acts', params: { treeId } }">Tous les actes</UButton>
    <p v-if="!seesActs(summary.access)">{{ summary?.access.branch ? 'Les actes entiers ne sont pas montrés quand une seule branche est partagée.' : 'Les actes ne sont pas montrés quand les personnes vivantes sont masquées.' }}</p>
    <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: retry }]" />
    <p v-else-if="!act || !tree" class="appear-late text-muted" role="status">Chargement de l’acte…</p>
    <template v-else>
      <header>
        <h1 class="text-2xl font-semibold tracking-tight text-balance break-words text-highlighted sm:text-3xl">{{ title }}</h1>
        <UButton v-if="mayPropose" class="mt-4" color="neutral" variant="subtle" icon="i-lucide-pencil" @click="contribution = { kind: 'new', title: 'Compléter cette source', content: { kind: 'act', act: actId, fields: { ...act.fields } } }">Proposer de compléter</UButton>
        <div v-if="mayModify" class="mt-4 flex flex-wrap gap-2">
          <UButton icon="i-lucide-file-plus-2" :variant="act.facts.length > 0 ? 'subtle' : 'solid'" :color="act.facts.length > 0 ? 'neutral' : 'primary'" :to="{ name: 'act-entry', params: { treeId }, query: { acte: actId } }">Saisir ce qu’il contient</UButton>
          <UButton color="neutral" variant="subtle" icon="i-lucide-pencil" @click="edit">Modifier</UButton>
          <UButton color="error" variant="ghost" icon="i-lucide-trash-2" @click="isDeleting = true; problem = ''">Supprimer</UButton>
        </div>
      </header>

      <div class="grid items-start gap-8" :class="readers > 0 && 'lg:grid-cols-2'">
        <div v-if="readers > 0" class="min-w-0 space-y-4" :class="readers === 1 && 'lg:self-stretch'">
          <ActImages v-if="images.length > 0" :images="images" :class="readerSize" />
          <ActPdf v-for="url in pdfs" :key="url" :url="url" :class="readerSize" />
        </div>
        <div class="min-w-0 space-y-8">
          <section v-if="facts.length > 0 || act.fields.link" aria-labelledby="where-title">
            <h2 id="where-title" class="mb-2 text-lg font-semibold text-highlighted">Où se trouve l’acte</h2>
            <dl class="space-y-1">
              <div v-for="fact in facts" :key="fact.label"><dt class="inline text-muted">{{ fact.label }} : </dt><dd class="inline break-words text-default">{{ fact.value }}</dd></div>
            </dl>
            <UButton v-if="isWebAddress(act.fields.link)" class="mt-2" color="neutral" variant="subtle" size="sm" icon="i-lucide-external-link" :href="act.fields.link" target="_blank" rel="noopener noreferrer">Voir en ligne</UButton>
            <p v-else-if="act.fields.link" class="break-words text-default">{{ act.fields.link }}</p>
          </section>
          <section aria-labelledby="text-title">
            <h2 id="text-title" class="mb-2 text-lg font-semibold text-highlighted">Transcription</h2>
            <NoteText v-if="act.fields.transcription" :text="act.fields.transcription" />
            <p v-else class="text-muted">Pas encore de transcription.</p>
          </section>
          <section aria-labelledby="facts-title">
            <h2 id="facts-title" class="mb-2 text-lg font-semibold text-highlighted">Ce qu’il appuie</h2>
            <p v-if="act.facts.length === 0" class="text-muted">Aucune fiche ne cite encore cet acte.</p>
            <ul v-else class="divide-y divide-default rounded-lg bg-default ring ring-default">
              <li v-for="(fact, rank) in act.facts" :key="rank" class="px-4 py-3">
                <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span class="font-medium text-highlighted">{{ fact.label ?? 'Fiche entière' }}</span>
                  <UBadge v-if="fact.quality && confidenceLabel(fact.quality)" size="sm" variant="subtle" :color="fact.quality === '3' ? 'success' : fact.quality === '2' ? 'info' : 'warning'">{{ confidenceLabel(fact.quality) }}</UBadge>
                </p>
                <p><template v-for="(id, position) in fact.personIds" :key="id"><template v-if="position > 0"> et </template><PersonLink :tree="tree" :person-id="id" /></template></p>
                <p v-if="detailOf(fact)" class="text-sm text-muted">{{ detailOf(fact) }}</p>
              </li>
            </ul>
          </section>
          <section v-if="act.notes.length + documents.length > 0" class="space-y-3" aria-label="Notes et documents">
            <NoteText v-for="(note, rank) in act.notes" :key="rank" :text="note" />
            <MediaList :tree-id="treeId" :media="documents" />
          </section>
        </div>
      </div>

      <ContributionEditor v-if="mayPropose" v-model:target="contribution" :tree="tree" />
      <UModal v-model:open="isEditing" title="Modifier l’acte" :dismissible="false">
        <template #body>
          <form v-if="fields" id="act-form" class="space-y-5" @submit.prevent="save">
            <ActFieldset v-model="fields" :repositories="list?.repositories ?? []" />
            <ul v-if="images.length > 0" class="flex flex-wrap gap-3">
              <li v-for="image in images.filter(({ recordId }) => !removed.includes(recordId))" :key="image.url" class="relative">
                <img :src="image.url" :alt="image.title" class="size-20 rounded-md bg-elevated object-cover ring ring-default">
                <UButton class="absolute -top-2 -right-2 rounded-full" color="neutral" variant="solid" size="xs" icon="i-lucide-x" aria-label="Retirer cette image" @click="removed.push(image.recordId)" />
              </li>
            </ul>
            <ImageAdder v-model="drafts" v-model:busy="isPreparing" :disabled="isSaving" />
            <UAlert v-if="problem" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" :disabled="isSaving" @click="isEditing = false">Annuler</UButton>
            <UButton type="submit" form="act-form" :loading="isSaving" :disabled="isPreparing">Enregistrer</UButton>
          </div>
        </template>
      </UModal>
      <UModal v-model:open="isDeleting" title="Supprimer cet acte ?" description="Tu pourras annuler depuis l’historique.">
        <template #body>
          <p>Ses images partent avec lui.<template v-if="act.facts.length > 0"> {{ plural(act.facts.length, 'information perd', 'informations perdent') }} cette source, mais les fiches gardent leurs dates, leurs lieux et leurs personnes.</template></p>
          <UAlert v-if="problem" class="mt-4" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" @click="isDeleting = false">Garder</UButton>
            <UButton color="error" :loading="isSaving" @click="remove">Supprimer</UButton>
          </div>
        </template>
      </UModal>
    </template>
  </UContainer>
</template>
