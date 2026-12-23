<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CASE_STATE_LABELS, looseClues, nextId, peopleOfCase, readingsOf, type Case, type CaseInput, type CaseState, type Clue, type Hypothesis, type Side, type Verdict } from '../../../core/research/cases.ts'
import { blankReading, MAX_PEOPLE, type Reading } from '../../../core/research/journal.ts'
import { readingFor } from '../../../core/research/research.ts'
import CaseAround from '../components/research/CaseAround.vue'
import CaseEditor from '../components/research/CaseEditor.vue'
import ClueItem from '../components/research/ClueItem.vue'
import HypothesisCard from '../components/research/HypothesisCard.vue'
import MissingTree from '../components/research/MissingTree.vue'
import NoteText from '../components/person/NoteText.vue'
import PersonLink from '../components/person/PersonLink.vue'
import ReadingEditor from '../components/research/ReadingEditor.vue'
import ReadingItem from '../components/research/ReadingItem.vue'
import { useCases, type CaseTarget } from '../data/cases.ts'
import { todayText, useJournal, type ReadingTarget } from '../data/journal.ts'
import { useTreeData } from '../data/tree-data.ts'
import { errorNotice } from '../ui/notices.ts'
import { summaryOf } from '../data/trees.ts'

/** Un dossier d'énigme. */
const route = useRoute()
const router = useRouter()
const toast = useToast()
const treeId = Number(route.params.treeId)
/** Garde le dernier dossier pendant que la page change. */
const caseId = computed<number>((previous) => (route.name === 'case' ? Number(route.params.caseId) : (previous ?? 0)))
const summary = computed(() => summaryOf(treeId))
const { tree, error: treeError, reload } = useTreeData(() => treeId)
const { isMine, cases, error, retry, save, remove } = useCases(() => treeId)
const { journal, remove: removeReading } = useJournal(() => treeId)
const one = computed(() => cases.value?.find(({ id }) => id === caseId.value))

const target = ref<CaseTarget>()
const readingTarget = ref<ReadingTarget>()
const isDeleting = ref(false)
const isWorking = ref(false)

const ORDER: Record<Verdict, number> = { kept: 0, open: 1, dropped: 2 }
const hypotheses = computed(() => (one.value?.hypotheses ?? []).toSorted((a, b) => ORDER[a.verdict] - ORDER[b.verdict]))
const loose = computed(() => (one.value ? looseClues(one.value) : []))
const readings = computed(() => (one.value && journal.value ? readingsOf(one.value, journal.value.readings) : []))
const people = computed(() => one.value?.personIds.filter((id) => tree.value?.personOf.has(id)) ?? [])
const goneCount = computed(() => (one.value?.personIds.length ?? 0) - people.value.length)

/** Un geste fait pendant que le précédent s'enregistre attend son tour, au lieu d'être perdu. */
let last = Promise.resolve()
function run(change: () => Promise<void>) {
  isWorking.value = true
  const own = last.then(change).catch((cause: unknown) => {
    toast.add(errorNotice(cause))
  }).finally(() => {
    if (last === own) isWorking.value = false
  })
  last = own
  return own
}
const change = (edit: (current: Case) => CaseInput) => run(() => save(caseId.value, edit))
const setState = (state: CaseState) => change((current) => ({ ...current, state }))
const judge = (id: number, verdict: Verdict) => change((current) => ({ ...current, hypotheses: current.hypotheses.map((hypothesis) => (hypothesis.id === id ? { ...hypothesis, verdict } : hypothesis)) }))
const erase = () => run(async () => {
  await remove(caseId.value)
  isDeleting.value = false
  toast.add({ title: 'Énigme supprimée', icon: 'i-lucide-check' })
  await router.push({ name: 'cases', params: { treeId } })
})

const editCase = () => (target.value = { kind: 'case', one: one.value!, input: one.value! })
const editHypothesis = (item: Hypothesis = { id: nextId(one.value!.hypotheses), text: '', personId: null, verdict: 'open' }) => (target.value = { kind: 'hypothesis', one: one.value!, item })
const editClue = (item: Clue) => (target.value = { kind: 'clue', one: one.value!, item })
const addClue = (hypothesisId?: number, side: Side = 'for') => editClue({ id: nextId(one.value!.clues), text: '', reference: '', link: '', actId: null, weights: hypothesisId === undefined ? [] : [{ hypothesisId, side }] })
const noteReading = () => (readingTarget.value = { reading: { ...blankReading(todayText()), personIds: peopleOfCase(one.value!).filter((id) => tree.value!.personOf.has(id)).slice(0, MAX_PEOPLE) } })
const editReading = ({ id, ...reading }: Reading) => (readingTarget.value = { id, reading })
const COLORS = { open: 'info', paused: 'warning', solved: 'success' } as const
</script>

<template>
  <MissingTree v-if="!summary || !isMine" />
  <UContainer v-else as="main" class="flex-1 space-y-8 py-8 sm:py-10">
    <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'cases', params: { treeId } }">Toutes les énigmes</UButton>
    <UAlert v-if="(error && !cases) || (treeError && !tree)" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error || treeError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void (error ? retry() : reload()) }]" />
    <p v-else-if="!cases || (!tree && summary.import)" class="appear-late py-8 text-center text-muted" role="status">Chargement de l’énigme…</p>
    <div v-else-if="!one || !tree" class="py-8 text-center">
      <h1 class="text-2xl font-semibold text-highlighted">Cette énigme n’existe plus</h1>
      <p class="mt-2 text-muted">Elle a été supprimée.</p>
    </div>
    <template v-else>
      <header class="space-y-3">
        <UBadge :color="COLORS[one.state]" variant="subtle" size="lg">{{ CASE_STATE_LABELS[one.state] }}</UBadge>
        <h1 class="text-2xl font-semibold tracking-tight text-balance break-words text-highlighted sm:text-3xl">{{ one.question }}</h1>
        <p v-if="one.personIds.length > 0" class="break-words text-default">
          <template v-for="(id, rank) in people" :key="id">{{ rank > 0 ? ', ' : '' }}<PersonLink :tree="tree" :person-id="id" /> <span class="text-sm text-muted tabular-nums">{{ tree.personOf.get(id)?.life }}</span></template><span v-if="goneCount > 0" class="text-muted">{{ people.length > 0 ? ' et ' : '' }}{{ goneCount === 1 ? 'une personne retirée' : `${goneCount} personnes retirées` }} de l’arbre</span>
        </p>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="one.state !== 'open'" icon="i-lucide-play" :loading="isWorking" @click="setState('open')">Reprendre</UButton>
          <template v-else>
            <UButton color="neutral" variant="subtle" icon="i-lucide-pause" :disabled="isWorking" @click="setState('paused')">Mettre en pause</UButton>
            <UButton color="neutral" variant="subtle" icon="i-lucide-circle-check-big" :disabled="isWorking" @click="setState('solved')">Marquer résolue</UButton>
          </template>
          <UButton color="neutral" variant="subtle" icon="i-lucide-pencil" @click="editCase">Modifier</UButton>
          <UButton color="error" variant="ghost" icon="i-lucide-trash-2" @click="isDeleting = true">Supprimer</UButton>
        </div>
      </header>

      <section v-if="one.note" aria-labelledby="note-title" class="rounded-xl bg-primary/5 p-5 ring ring-primary/40">
        <h2 id="note-title" class="text-sm text-muted">Où j’en suis</h2>
        <NoteText :text="one.note" />
      </section>

      <section aria-labelledby="hypotheses-title" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="hypotheses-title" class="text-xl font-semibold text-highlighted">Hypothèses</h2>
          <div class="flex flex-wrap gap-2">
            <UButton icon="i-lucide-lightbulb" @click="editHypothesis()">Ajouter une hypothèse</UButton>
            <UButton color="neutral" variant="subtle" icon="i-lucide-plus" @click="addClue()">Ajouter un indice</UButton>
          </div>
        </div>
        <p v-if="hypotheses.length === 0" class="max-w-prose text-muted">Écris chaque réponse possible, même peu probable. Tu noteras ensuite ce qui l’appuie et ce qui la contredit.</p>
        <ul v-else class="space-y-4" aria-label="Hypothèses">
          <HypothesisCard v-for="hypothesis in hypotheses" :key="hypothesis.id" :tree="tree" :one="one" :hypothesis="hypothesis" @edit="editHypothesis(hypothesis)" @judge="judge(hypothesis.id, $event)" @add="addClue(hypothesis.id, $event)" @edit-clue="editClue" />
        </ul>
        <section v-if="loose.length > 0" aria-labelledby="loose-title" class="rounded-xl bg-default p-5 ring ring-default">
          <h3 id="loose-title" class="font-semibold text-highlighted">Indices à classer</h3>
          <p class="text-sm text-muted">Modifie un indice pour dire quelle hypothèse il appuie ou contredit.</p>
          <ul class="mt-3 space-y-2" aria-label="Indices à classer"><ClueItem v-for="clue in loose" :key="clue.id" :tree-id="treeId" :clue="clue" @edit="editClue(clue)" /></ul>
        </section>
      </section>

      <section aria-labelledby="readings-title" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="readings-title" class="text-xl font-semibold text-highlighted">Registres déjà vus</h2>
          <UButton color="neutral" variant="subtle" icon="i-lucide-notebook-pen" @click="noteReading">Noter un registre</UButton>
        </div>
        <ul v-if="readings.length > 0" class="divide-y divide-default rounded-xl bg-default p-5 ring ring-default" aria-label="Registres déjà vus">
          <ReadingItem v-for="reading in readings" :key="reading.id" :tree="tree" :reading="reading" @edit="editReading(reading)" @remove="removeReading(reading)" />
        </ul>
        <p v-else class="max-w-prose text-muted">Les registres de ton journal lus pour ces personnes, ou pour celles de tes hypothèses, s’affichent ici.</p>
      </section>

      <CaseAround :tree="tree" :one="one" @note="(act, personId) => (readingTarget = { reading: readingFor(act, personId, todayText()) })" />

      <CaseEditor v-model:target="target" :tree="tree" />
      <ReadingEditor v-model:target="readingTarget" :tree="tree" />
      <UModal v-model:open="isDeleting" title="Supprimer cette énigme ?" description="Cette action ne peut pas être annulée.">
        <template #body><p class="text-default">Ses hypothèses et ses indices seront effacés. L’arbre et ton journal ne changent pas. Pour la garder de côté, mets-la plutôt en pause.</p></template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" @click="isDeleting = false">Annuler</UButton>
            <UButton color="error" :loading="isWorking" @click="erase">Supprimer l’énigme</UButton>
          </div>
        </template>
      </UModal>
    </template>
  </UContainer>
</template>
