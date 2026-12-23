<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  CASE_NOTE_MAX, CASE_TEXT_MAX, caseProblem, MAX_CASE_PEOPLE, SIDE_LABELS, SIDES, withoutHypothesis, type CaseInput, type Clue, type Hypothesis, type Side,
} from '../../../../core/research/cases.ts'
import { useActs } from '../../data/acts.ts'
import { hypothesisName, useCases, type CaseTarget } from '../../data/cases.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { messageOf } from '../../data/trees.ts'
import ActPicker from '../acts/ActPicker.vue'
import PeopleField from '../editor/PeopleField.vue'

/** Fenêtre où s'écrit un dossier d'énigme, une hypothèse ou un indice. */
const props = defineProps<{ tree: LoadedTree }>()
const target = defineModel<CaseTarget | undefined>('target', { required: true })
const emit = defineEmits<{ opened: [id: number] }>()
const { open, save } = useCases(() => props.tree.treeId)

/** Copie de la cible : elle reste affichée pendant que la fenêtre se ferme. */
const shown = ref<CaseTarget>()
const error = ref('')
const isSaving = ref(false)
const isPickingAct = ref(false)
let initial = ''
const isDirty = computed(() => JSON.stringify(shown.value) !== initial)
watch(target, (next) => {
  if (!next) return
  initial = JSON.stringify(next)
  shown.value = JSON.parse(initial) as CaseTarget
  error.value = ''
  isPickingAct.value = false
})
const { list: acts } = useActs(() => props.tree.treeId, () => target.value?.kind === 'clue')
const actTitle = (id: number) => acts.value?.acts.find((act) => act.id === id)?.title ?? 'Acte retiré de l’arbre'

const list = computed((): readonly { id: number }[] => (shown.value?.kind === 'hypothesis' ? shown.value.one.hypotheses : shown.value?.kind === 'clue' ? shown.value.one.clues : []))
const isNew = computed(() => shown.value !== undefined && (shown.value.kind === 'case' ? !shown.value.one : !list.value.some(({ id }) => shown.value!.kind !== 'case' && id === shown.value!.item.id)))
const TITLES = { case: ['Nouvelle énigme', 'Modifier cette énigme'], hypothesis: ['Ajouter une hypothèse', 'Modifier cette hypothèse'], clue: ['Ajouter un indice', 'Modifier cet indice'] } as const
const title = computed(() => (shown.value ? TITLES[shown.value.kind][isNew.value ? 0 : 1] : ''))

const personIds = computed({
  get: () => (shown.value?.kind === 'hypothesis' && shown.value.item.personId !== null ? [shown.value.item.personId] : []),
  set: ([id]: number[]) => {
    if (shown.value?.kind === 'hypothesis') shown.value.item.personId = id ?? null
  },
})
const sideOf = (clue: Clue, id: number) => clue.weights.find(({ hypothesisId }) => hypothesisId === id)?.side
function weigh(clue: Clue, hypothesisId: number, side: Side | undefined) {
  clue.weights = [...clue.weights.filter((one) => one.hypothesisId !== hypothesisId), ...(side ? [{ hypothesisId, side }] : [])]
}

/** Remplace l'élément du même numéro, ou l'ajoute à la fin. */
const put = <T extends Hypothesis | Clue>(all: readonly T[], item: T): T[] => (all.some(({ id }) => id === item.id) ? all.map((one) => (one.id === item.id ? item : one)) : [...all, item])
function changed(sent: CaseTarget, one: CaseInput): CaseInput {
  if (sent.kind === 'case') return { ...one, question: sent.input.question, note: sent.input.note, personIds: sent.input.personIds }
  return sent.kind === 'hypothesis' ? { ...one, hypotheses: put(one.hypotheses, sent.item) } : { ...one, clues: put(one.clues, sent.item) }
}

async function run(change: () => Promise<void>) {
  if (isSaving.value) return
  isSaving.value = true
  error.value = ''
  try {
    await change()
    target.value = undefined
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
async function send() {
  const sent = shown.value
  if (!sent) return
  error.value = caseProblem(changed(sent, sent.kind === 'case' ? sent.input : sent.one)) ?? ''
  if (error.value) return
  await run(async () => {
    if (sent.kind === 'case' && !sent.one) emit('opened', await open(sent.input))
    else await save(sent.one!.id, (one) => changed(sent, one))
  })
}
const remove = () => run(async () => {
  const sent = shown.value
  if (sent?.kind === 'hypothesis') await save(sent.one.id, (one) => withoutHypothesis(one, sent.item.id))
  if (sent?.kind === 'clue') await save(sent.one.id, (one) => ({ ...one, clues: one.clues.filter(({ id }) => id !== sent.item.id) }))
})
</script>

<template>
  <!-- Un clic à côté ne fait pas perdre une saisie commencée. -->
  <UModal :open="target !== undefined" :title="title" description="Tes énigmes sont privées : tes invités ne les voient pas." :dismissible="!isDirty" @update:open="!$event && (target = undefined)">
    <template #body>
      <form v-if="shown" id="case-form" class="space-y-6" @submit.prevent="send">
        <template v-if="shown.kind === 'case'">
          <UFormField label="Question"><UInput v-model="shown.input.question" size="lg" class="w-full" autocomplete="off" placeholder="Qui sont les parents de… ?" /></UFormField>
          <PeopleField v-model="shown.input.personIds" :tree="tree" label="Personnes concernées" help="L’appli cherche autour d’elles les témoins qui reviennent et les actes à trouver." :max="MAX_CASE_PEOPLE" />
          <UFormField label="Où j’en suis" help="Pour reprendre au bon endroit, même dans six mois."><UTextarea v-model="shown.input.note" size="lg" class="w-full" :rows="3" autoresize :maxrows="12" :maxlength="CASE_NOTE_MAX" /></UFormField>
        </template>

        <template v-else-if="shown.kind === 'hypothesis'">
          <UFormField label="Hypothèse"><UTextarea v-model="shown.item.text" size="lg" class="w-full" :rows="2" autoresize :maxrows="8" :maxlength="CASE_TEXT_MAX" placeholder="Il serait né dans le village voisin…" /></UFormField>
          <PeopleField v-model="personIds" :tree="tree" label="Personne désignée" help="Facultatif, si elle est déjà dans l’arbre." :max="1" />
        </template>

        <template v-else>
          <UFormField label="Ce que dit l’indice"><UTextarea v-model="shown.item.text" size="lg" class="w-full" :rows="2" autoresize :maxrows="8" :maxlength="CASE_TEXT_MAX" placeholder="Un fait par indice" /></UFormField>
          <fieldset v-if="shown.one.hypotheses.length > 0" class="space-y-3">
            <legend class="mb-2 text-sm font-medium text-default">Ce qu’il change</legend>
            <div v-for="hypothesis in shown.one.hypotheses" :key="hypothesis.id" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2" role="group" :aria-label="hypothesisName(tree, hypothesis)">
              <p class="min-w-0 flex-1 basis-40 text-sm break-words text-default">{{ hypothesisName(tree, hypothesis) }}</p>
              <div class="flex gap-1">
                <UButton
                  v-for="side in SIDES" :key="side" size="sm" :color="sideOf(shown.item, hypothesis.id) !== side ? 'neutral' : side === 'for' ? 'success' : 'error'" :variant="sideOf(shown.item, hypothesis.id) === side ? 'subtle' : 'outline'"
                  :aria-pressed="sideOf(shown.item, hypothesis.id) === side" @click="weigh(shown.item, hypothesis.id, sideOf(shown.item, hypothesis.id) === side ? undefined : side)"
                >
                  {{ SIDE_LABELS[side] }}
                </UButton>
              </div>
            </div>
          </fieldset>
          <UFormField label="Où tu l’as lu"><UInput v-model="shown.item.reference" size="lg" class="w-full" autocomplete="off" placeholder="Mariages 1801-1805, vue 12" /></UFormField>
          <UFormField label="Lien"><UInput v-model="shown.item.link" size="lg" class="w-full" autocomplete="off" inputmode="url" placeholder="https://" /></UFormField>
          <div class="space-y-2">
            <p class="text-sm font-medium text-default">Acte de l’arbre</p>
            <div v-if="shown.item.actId !== null" class="flex items-center justify-between gap-2 rounded-lg bg-default px-3 py-1.5 ring ring-default">
              <p class="min-w-0 text-sm break-words text-highlighted">{{ actTitle(shown.item.actId) }}</p>
              <UButton color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Ne plus citer cet acte" title="Ne plus citer cet acte" @click="shown.item.actId = null" />
            </div>
            <ActPicker v-else-if="isPickingAct" :tree-id="tree.treeId" @pick="shown.item.actId = $event.id" />
            <UButton v-else color="neutral" variant="subtle" icon="i-lucide-book-open-text" @click="isPickingAct = true">Citer un acte</UButton>
          </div>
        </template>
      </form>
    </template>
    <template #footer>
      <div class="w-full space-y-3">
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
        <div class="flex justify-end gap-2">
          <UButton v-if="!isNew && shown?.kind !== 'case'" class="mr-auto" color="error" variant="ghost" icon="i-lucide-trash-2" :disabled="isSaving" @click="remove">Supprimer</UButton>
          <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
          <UButton type="submit" form="case-form" :loading="isSaving">Enregistrer</UButton>
        </div>
      </div>
    </template>
  </UModal>
</template>
