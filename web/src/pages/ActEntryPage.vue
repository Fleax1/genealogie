<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router'
import type { ActEntry, CitedPerson } from '../../../core/edit/act-entry.ts'
import { citedFrom, citesParents, onlyPartner, parentRows, planChoices, unionOf, type CitedRow } from '../../../core/edit/act-form.ts'
import { ACT_TAGS, actLabel, actTitle, blankAct, isCoupleAct, otherEvent, type ActFields, type ActTag, type EventPlan } from '../../../core/edit/acts.ts'
import { displayName } from '../../../core/text/names.ts'
import type { PersonDetails } from '../../../core/tree/person-details.ts'
import { canModify } from '../../../core/sharing/sharing.ts'
import { useAct, useActs, type DraftImage } from '../data/acts.ts'
import { api, mediaUrl } from '../api.ts'
import ActFieldset from '../components/acts/ActFieldset.vue'
import ActImages from '../components/acts/ActImages.vue'
import ActPdf from '../components/acts/ActPdf.vue'
import CitedPersonRow from '../components/acts/CitedPersonRow.vue'
import DateField from '../components/editor/DateField.vue'
import ImageAdder from '../components/acts/ImageAdder.vue'
import MissingTree from '../components/research/MissingTree.vue'
import PlaceField from '../components/editor/PlaceField.vue'
import QualitySelect from '../components/acts/QualitySelect.vue'
import WhoField from '../components/acts/WhoField.vue'
import { useEditing } from '../data/editing.ts'
import { useTreeData } from '../data/tree-data.ts'
import { messageOf, summaryOf } from '../data/trees.ts'

/** Saisie d'un acte sur un seul écran : où il est, ce qu'il dit, et toutes les personnes qu'il cite. */
type Who = Exclude<CitedPerson['who'], { name: string }>
interface Principal { who: Who | undefined; search: string; job: string }

const route = useRoute()
const router = useRouter()
const toast = useToast()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, error: treeError, reload } = useTreeData(() => treeId)
const { saveAct } = useEditing(() => treeId)
const { list } = useActs(() => treeId)
const actId = Number(route.query.acte) || undefined
const { act, error: actError } = useAct(() => treeId, () => actId)

const fields = ref<ActFields>(blankAct())
const event = ref<{ tag: ActTag; type: string; date: string; place: string }>({ tag: ACT_TAGS.find((tag) => tag === route.query.sorte) ?? 'BIRT', type: '', date: '', place: '' })
const other = ref({ date: '', place: '' })
const principals = ref<Principal[]>([{ who: undefined, search: '', job: '' }, { who: undefined, search: '', job: '' }])
const rows = ref<(CitedRow & { search: string })[]>([])
const quality = ref('3')
const drafts = shallowRef<DraftImage[]>([])
const isPreparing = ref(false)
const isSaving = ref(false)
const error = ref('')
let last = 0
const nextKey = () => ++last
const newest = ref(0)

const isCouple = computed(() => isCoupleAct(event.value.tag))
const people = computed(() => principals.value.slice(0, isCouple.value ? 2 : 1))
const idOf = (who: Who | undefined) => (who && 'id' in who ? who.id : undefined)
const nameOf = (who: Who | undefined) => (!who ? undefined : 'id' in who ? tree.value?.personOf.get(who.id) : who.person)
const named = computed(() => people.value.map(({ who }) => {
  const one = nameOf(who)
  return { name: one ? displayName(one) : '', surname: one?.surname ?? '' }
}))
const suggestion = computed(() => actTitle(event.value, named.value.flatMap(({ name }) => name || [])))

/** Refait les lignes des parents d'une personne. Les autres personnes citées restent. */
function resetParents(of: number) {
  if (!tree.value) return
  const kept = rows.value.filter((row) => !(row.isParent && row.of === of))
  const isWanted = citesParents(event.value.tag) && (of === 0 || isCouple.value)
  const next = isWanted ? parentRows(tree.value, idOf(principals.value[of]!.who), of, nextKey).map((row) => ({ ...row, search: '' })) : []
  rows.value = [...kept.filter(({ isParent }) => isParent), ...next].sort((a, b) => a.of - b.of).concat(kept.filter(({ isParent }) => !isParent))
}
function setPrincipal(rank: number, who: CitedPerson['who'] | undefined) {
  if (who && 'name' in who) return
  principals.value[rank]!.who = who
  resetParents(rank)
  const id = idOf(who)
  if (rank === 0 && id !== undefined && tree.value && !principals.value[1]!.who) setPartner(id)
}
function setPartner(id: number) {
  const partner = onlyPartner(tree.value!, id, event.value.tag)
  if (partner !== undefined) setPrincipal(1, { id: partner })
}
// Changer de sorte d'acte garde ce qui est saisi. Les lignes des parents ne se refont que si leur présence change.
watch(() => event.value.tag, (tag, before) => {
  const shape = (one: string) => `${citesParents(one)} ${isCoupleAct(one)}`
  const id = idOf(principals.value[0]!.who)
  if (isCouple.value && id !== undefined && !principals.value[1]!.who) setPartner(id)
  if (shape(tag) !== shape(before)) {
    if (!isCouple.value) rows.value = rows.value.map((row) => (row.isParent ? row : { ...row, of: 0 }))
    if (citesParents(tag) !== citesParents(before)) resetParents(0)
    resetParents(1)
  }
  plan.value = undefined
})

// Ce que la fiche sait déjà : la date de l'acte peut la confirmer, la corriger ou la contredire.
const details = shallowRef<PersonDetails>()
watch([() => idOf(principals.value[0]!.who), tree], async ([id]) => {
  if (id === undefined) {
    details.value = undefined
    return
  }
  try {
    const found = await api.readPerson(treeId, id)
    if (idOf(principals.value[0]!.who) === id) details.value = found
  } catch (cause) {
    error.value = messageOf(cause)
  }
})
const familyId = computed(() => (tree.value && isCouple.value ? unionOf(tree.value, people.value.map(({ who }) => idOf(who))) : null))
const known = computed(() => {
  const records = details.value?.id === idOf(principals.value[0]!.who) ? details.value?.editable : undefined
  return (isCouple.value ? records?.find(({ recordId }) => recordId === familyId.value) : records?.[0])?.events ?? []
})
const choices = computed(() => planChoices(known.value, event.value))
const keyOf = ({ at, mode }: EventPlan) => `${at} ${mode}`
/** Choix de l'utilisateur. Sans lui, celui que propose l'appli suit la date saisie. */
const plan = ref<string>()
const chosen = computed(() => choices.value.find((one) => keyOf(one.plan) === plan.value) ?? choices.value[0])

// Un acte déposé reprend ses champs, et une fiche ouverte devient la personne concernée.
const isReady = ref(false)
let initial = ''
const state = () => JSON.stringify([fields.value, event.value, other.value, principals.value, rows.value, quality.value, drafts.value.length])
watch([tree, act], () => {
  if (isReady.value || !tree.value || (actId !== undefined && !act.value)) return
  if (act.value) fields.value = { ...act.value.fields }
  const personId = Number(route.query.personne)
  setPrincipal(0, tree.value.personOf.has(personId) ? { id: personId } : undefined)
  const partnerId = Number(route.query.conjoint)
  if (isCouple.value && tree.value.personOf.has(partnerId)) setPrincipal(1, { id: partnerId })
  isReady.value = true
  initial = state()
}, { immediate: true })
const isDirty = () => isReady.value && state() !== initial

const images = computed(() => [
  ...(act.value?.media ?? []).flatMap((one) => (one.state === 'stored' && one.kind === 'image' ? [{ url: mediaUrl(treeId, one), title: one.title }] : [])),
  ...drafts.value.map(({ url, title }) => ({ url, title })),
])
/** Sans image, l'acte se lit dans son PDF. */
const pdf = computed(() => {
  const found = images.value.length > 0 ? undefined : act.value?.media.find(({ state, kind }) => state === 'stored' && kind === 'pdf')
  return found && mediaUrl(treeId, found)
})
const hasReader = computed(() => images.value.length > 0 || pdf.value !== undefined)
const READER = 'h-[45vh] max-lg:sticky max-md:top-14 md:max-lg:top-26 max-lg:z-5 max-lg:bg-(--page-ground) lg:sticky lg:top-32 lg:h-[calc(100dvh-10rem)] xl:top-22 xl:h-[calc(100dvh-7.5rem)]'

async function addRow() {
  const key = nextKey()
  rows.value.push({ key, role: event.value.tag === 'CHR' ? (rows.value.some(({ role }) => role === 'godfather') ? 'godmother' : 'godfather') : 'witness', of: 0, state: 'cited', job: '', words: '', isParent: false, search: '' })
  newest.value = key
  await nextTick()
}

function problem(): string {
  const typed = [...people.value, ...rows.value].find(({ who, search }) => !who && search.trim() !== '')
  if (typed) return `« ${typed.search.trim()} » : choisis dans la liste s’il faut relier une fiche, en créer une ou citer seulement le nom.`
  if (!people.value[0]!.who) return 'Dis d’abord quelle personne l’acte concerne.'
  if (rows.value.some(({ who, isParent }) => !who && !isParent)) return 'Une personne citée n’a pas de nom. Complète-la, ou retire-la.'
  if (event.value.tag === 'EVEN' && event.value.type.trim() === '') return 'Donne un nom à cet acte. Par exemple : bail, inventaire.'
  return ''
}
async function send() {
  if (isSaving.value || isPreparing.value || !tree.value) return
  error.value = problem()
  if (error.value) return
  isSaving.value = true
  const entry: ActEntry = {
    actId: actId ?? null,
    fields: fields.value,
    event: { ...event.value, ...(chosen.value?.plan ?? { at: null, mode: 'cite' }) },
    other: otherEvent(event.value.tag) ? other.value : { date: '', place: '' },
    people: people.value.flatMap(({ who, job }) => (who ? [{ who, job }] : [])),
    familyId: familyId.value,
    cited: citedFrom(rows.value),
    quality: quality.value,
  }
  try {
    const answer = await saveAct(tree.value, { kind: 'enter', entry }, drafts.value.map(({ blob }) => blob), 'Acte enregistré')
    isReady.value = false
    if (answer.actId === undefined) toast.add({ title: 'L’acte était déjà enregistré', icon: 'i-lucide-check' })
    await router.replace({ name: 'act', params: { treeId, actId: answer.actId ?? actId } })
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
/** Entrée, dans un champ, n'envoie pas une saisie à moitié faite. Ctrl + Entrée l'enregistre, d'où que l'on soit. */
function onEnter(pressed: KeyboardEvent) {
  if (pressed.ctrlKey || pressed.metaKey) {
    pressed.preventDefault()
    void send()
  } else if (pressed.target instanceof HTMLInputElement) pressed.preventDefault()
}

// Une longue saisie ne se perd pas d'un clic.
const leaving = shallowRef<RouteLocationNormalized>()
onBeforeRouteLeave((to) => {
  if (!isDirty()) return true
  leaving.value = to
  return false
})
function leave() {
  isReady.value = false
  if (leaving.value) void router.push(leaving.value.fullPath)
}
const warn = (closing: BeforeUnloadEvent) => {
  if (isDirty()) closing.preventDefault()
}
window.addEventListener('beforeunload', warn)
onBeforeUnmount(() => window.removeEventListener('beforeunload', warn))

const tagItems = ACT_TAGS.map((value) => ({ value, label: actLabel(value) }))
const otherLabel = computed(() => (otherEvent(event.value.tag) === 'BIRT' ? 'naissance' : 'décès'))
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <div>
      <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" @click="router.back()">Retour</UButton>
      <h1 class="mt-5 text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Saisir un acte</h1>
      <p class="mt-1 text-muted">Un seul écran pour l’acte et toutes les personnes qu’il cite.</p>
    </div>
    <p v-if="!canModify(summary.access)">Seules les personnes qui peuvent modifier les fiches saisissent des actes.</p>
    <UAlert v-else-if="treeError || actError" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="treeError || actError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <p v-else-if="!isReady && !tree" class="appear-late text-muted" role="status">Chargement de l’arbre…</p>
    <div v-else-if="tree" class="grid items-start gap-8" :class="hasReader && 'lg:grid-cols-2'">
      <ActImages v-if="images.length > 0" :images="images" :class="READER" />
      <ActPdf v-else-if="pdf" :url="pdf" :class="READER" />

      <form class="min-w-0 space-y-10" :class="!hasReader && 'max-w-3xl'" @submit.prevent="send" @keydown.enter="onEnter">
        <section class="space-y-4" aria-labelledby="fact-title">
          <h2 id="fact-title" class="text-lg font-semibold text-highlighted">Ce que dit l’acte</h2>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Sorte d’acte"><USelect v-model="event.tag" :items="tagItems" size="lg" class="w-full" /></UFormField>
            <UFormField v-if="event.tag === 'EVEN'" label="Nom de l’acte"><UInput v-model="event.type" size="lg" class="w-full" autocomplete="off" placeholder="Bail, inventaire, jugement…" /></UFormField>
          </div>
          <div v-for="(one, rank) in people" :key="rank" class="space-y-3">
            <UFormField :label="isCouple ? (rank === 0 ? 'Premier époux ou épouse' : 'Second époux ou épouse') : 'Personne concernée'">
              <WhoField v-model:search="one.search" :model-value="one.who" :tree="tree" :label="isCouple ? (rank === 0 ? 'Premier époux ou épouse' : 'Second époux ou épouse') : 'Personne concernée'" @update:model-value="setPrincipal(rank, $event)" />
            </UFormField>
            <UInput v-if="one.who && event.tag !== 'BIRT' && event.tag !== 'CHR'" v-model="one.job" size="lg" class="w-full" autocomplete="off" :aria-label="`Métier de ${named[rank]?.name} dans l’acte`" placeholder="Son métier dans l’acte" />
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <DateField v-model="event.date" label="Date de l’événement" />
            <PlaceField v-model="event.place" :places="tree.places" />
          </div>
          <div v-if="otherEvent(event.tag)" class="grid gap-4 sm:grid-cols-2">
            <DateField v-model="other.date" :label="`Date de ${otherLabel}, si l’acte la donne`" is-brief />
            <PlaceField v-model="other.place" :label="`Lieu de ${otherLabel}`" :places="tree.places" is-brief />
          </div>
          <URadioGroup
            v-if="choices.length > 0" :model-value="chosen && keyOf(chosen.plan)" :items="choices.map((one) => ({ value: keyOf(one.plan), label: one.label }))"
            :legend="`${actLabel(event.tag)} déjà dans la fiche`" class="rounded-lg bg-elevated p-4" @update:model-value="plan = String($event)"
          />
          <QualitySelect v-model="quality" class="sm:max-w-xs" />
        </section>

        <section class="space-y-4" aria-labelledby="cited-title">
          <div>
            <h2 id="cited-title" class="text-lg font-semibold text-highlighted">Personnes citées</h2>
            <p class="text-sm text-muted">« Vivant » ou « décédé » aide à estimer la période d’un décès inconnu.</p>
          </div>
          <CitedPersonRow
            v-for="(row, rank) in rows" :key="row.key" v-model="rows[rank]!" v-model:search="row.search" :tree="tree" :principals="named" :autofocus="row.key === newest"
            @remove="rows.splice(rank, 1)"
          />
          <UButton color="neutral" variant="subtle" icon="i-lucide-user-round-plus" @click="addRow">Ajouter une personne citée</UButton>
        </section>

        <section class="space-y-4" aria-labelledby="place-title">
          <h2 id="place-title" class="text-lg font-semibold text-highlighted">Où se trouve l’acte</h2>
          <ActFieldset v-model="fields" :repositories="list?.repositories ?? []" :suggestion="suggestion" />
          <ImageAdder v-model="drafts" v-model:busy="isPreparing" :disabled="isSaving" />
        </section>

        <div class="space-y-4 border-t border-default pt-6">
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
          <div class="flex flex-wrap items-center gap-3">
            <UButton type="submit" size="lg" :loading="isSaving" :disabled="isPreparing">Enregistrer l’acte</UButton>
            <UButton color="neutral" variant="ghost" size="lg" @click="router.back()">Annuler</UButton>
            <p class="text-sm text-muted max-lg:hidden"><UKbd value="ctrl" /> + <UKbd value="enter" /> pour enregistrer</p>
          </div>
        </div>
      </form>
    </div>
    <UModal :open="leaving !== undefined" title="Quitter sans enregistrer ?" description="Ce que tu as saisi pour cet acte sera perdu." @update:open="!$event && (leaving = undefined)">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="leaving = undefined">Continuer la saisie</UButton>
          <UButton color="error" @click="leave">Quitter</UButton>
        </div>
      </template>
    </UModal>
  </UContainer>
</template>
