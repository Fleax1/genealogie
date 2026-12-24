<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, provide, reactive, ref, useTemplateRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { concerns } from '../../../../core/research/checks.ts'
import { formatDate } from '../../../../core/dates/date-format.ts'
import { concernsPair } from '../../../../core/merge/duplicates.ts'
import { citedActs, lifeLine } from '../../../../core/tree/life-line.ts'
import type { Attachments, Media, PersonDetails } from '../../../../core/tree/person-details.ts'
import { FIELD_LABELS, isSought, MISSING_FIELDS } from '../../../../core/research/missing.ts'
import { PERIOD_FIELDS } from '../../../../core/tree/periods.ts'
import { GALLERY, mediaKey } from '../../ui/media-viewer.ts'
import { useChecks } from '../../data/checks.ts'
import { useDuplicates } from '../../data/duplicates.ts'
import { shownFields, useMissing } from '../../data/missing.ts'
import { contributedEvent } from '../../../../core/proposals/contribution.ts'
import type { RelativeTarget } from '../../../../core/edit/relative-choices.ts'
import { canModify, canPropose, seesActs } from '../../../../core/sharing/sharing.ts'
import { proposalsAbout } from '../../../../core/tree/drafts.ts'
import { useDrawnTree } from '../../data/drafts.ts'
import { useEditing, type ContributionTarget, type EditTarget } from '../../data/editing.ts'
import { relativesOf } from '../../../../core/tree/compact.ts'
import { usePersonDetails, type LoadedTree } from '../../data/tree-data.ts'
import { errorNotice } from '../../ui/notices.ts'
import { may } from '../../data/trees.ts'
import AttachmentList from '../acts/AttachmentList.vue'
import ChildBirth from './ChildBirth.vue'
import CitationsEditor, { type CitationsTarget } from '../acts/CitationsEditor.vue'
import ContributionEditor from '../proposals/ContributionEditor.vue'
import EventItem from './EventItem.vue'
import MediaViewer from '../acts/MediaViewer.vue'
import PeriodClues from '../research/PeriodClues.vue'
import DraftDialog from '../proposals/DraftDialog.vue'
import DraftNotice from '../proposals/DraftNotice.vue'
import PersonChecks from './PersonChecks.vue'
import PersonDuplicates from './PersonDuplicates.vue'
import PersonFamily from './PersonFamily.vue'
import PersonGaps from './PersonGaps.vue'
import PersonPhotos from './PersonPhotos.vue'
import PersonLinks from './PersonLinks.vue'
import PersonLink from './PersonLink.vue'
import RecordEditor from '../editor/RecordEditor.vue'
import SectionTabs from './SectionTabs.vue'

/** Contenu d'une fiche. La famille vient de l'arbre déjà chargé ; le reste arrive juste après. */
const props = defineProps<{ tree: LoadedTree; personId: number; /** Raccourcis vers les parties, sur une page qui ne montre qu'elle. */ hasTabs?: boolean }>()
/** Ce qui est proposé sur elle. */
const { tree: drawnTree, draft, count } = useDrawnTree(() => props.tree.treeId)
const drawn = computed(() => drawnTree.value ?? props.tree)
const waiting = computed(() => (draft.value ? proposalsAbout(draft.value, props.personId) : []))
const reviewing = ref<number>()
const { details, error, retry } = usePersonDetails(() => props.tree, () => props.personId)

const mayModify = computed(() => may(props.tree.treeId, canModify))
/** Un proche propose, avec les mêmes boutons : rien n'est écrit dans la fiche. */
const mayPropose = computed(() => may(props.tree.treeId, canPropose))

const { periodsOf, statusesOf } = useMissing(() => props.tree.treeId)
const periods = computed(() => {
  const found = periodsOf.value?.(props.personId) ?? {}
  return PERIOD_FIELDS.flatMap((field) => (found[field] ? [{ field, period: found[field] }] : []))
})

// Ce qui reste à faire sur elle. Chaque liste a son composant ; ici, seulement leur nombre.
const { split: checks } = useChecks(() => props.tree.treeId)
const { all: duplicates } = useDuplicates(() => props.tree.treeId)
const isThisOne = (id: number) => id === props.personId
const toDo = computed(() => {
  const statuses = statusesOf.value?.(props.personId)
  const gaps = statuses ? MISSING_FIELDS.filter((field) => shownFields.value.includes(field) && isSought(statuses[field].state)).length : 0
  return gaps + (checks.value?.open.filter((one) => concerns(one, isThisOne)).length ?? 0) + (duplicates.value?.open.filter((one) => concernsPair(one, isThisOne)).length ?? 0)
})

const isBranch = computed(() => may(props.tree.treeId, ({ branch }) => branch !== undefined))

const partnersOf = (familyId: number | undefined) =>
  (props.tree.unions.get(props.personId) ?? []).find(({ id }) => id === familyId)?.partners.filter((id) => id !== props.personId) ?? []

/** Noms qui apportent quelque chose de plus que le titre de la fiche. */
const names = computed(
  () => details.value?.names.filter((name, position) => position > 0 || name.nickname || name.label || size(name) > 0) ?? [],
)
const steps = computed(() => (details.value ? lifeLine(props.tree, props.personId, details.value.events) : []))
/** Sans les personnes vivantes, ou dans une seule branche, la page d'un acte est fermée. */
const maySeeActs = computed(() => may(props.tree.treeId, seesActs))
const acts = computed(() => (details.value ? citedActs(details.value) : []))
/** Ceux de la fiche entière sont déjà montrés avec ses notes. */
const eventActs = computed(() => acts.value.filter(({ uses }) => uses.some((use) => use !== 'Fiche entière')))
const relativeCount = computed(() => {
  const { parents, unions, siblings, halfSiblings } = relativesOf(props.tree, props.personId)
  return new Set([...parents.flatMap(({ people }) => people), ...unions.flatMap(({ partners, children }) => [...partners, ...children]), ...siblings, ...halfSiblings].map(({ id }) => id)).size
})
const hasPhotos = computed(() => photos.value.length > 0 || (person.value !== undefined && mayModify.value))
const hasActs = computed(() => acts.value.length > 0 || hasAbout.value || (details.value?.unions.length ?? 0) > 0 || person.value !== undefined)
const tabs = computed(() => [
  { id: 'vie', label: 'Vie' },
  { id: 'famille', label: 'Famille', count: relativeCount.value },
  ...(hasPhotos.value ? [{ id: 'photos', label: 'Photos', count: photos.value.length }] : []),
  ...(hasActs.value ? [{ id: 'actes', label: 'Actes', count: acts.value.length }] : []),
  ...(toDo.value > 0 || periods.value.length > 0 ? [{ id: 'recherche', label: 'À chercher', count: toDo.value }] : []),
])
const isHidden = computed(() => props.tree.personOf.get(props.personId)?.isHidden)
const size = ({ notes, citations, media }: Attachments) => notes.length + citations.length + media.length
const isPhoto = ({ kind, state }: Media) => kind === 'image' && state === 'stored'
const photos = computed(() => details.value?.about.media.filter(isPhoto) ?? [])
/** Le reste : notes, sources et documents. */
const about = computed(() => details.value && { ...details.value.about, media: details.value.about.media.filter((one) => !isPhoto(one)) })
const hasAbout = computed(() => about.value && size(about.value) > 0)
const isEmpty = computed(() => {
  const one = details.value
  return one && one.events.length + one.associates.length + one.appearances.length + one.unions.length + names.value.length + photos.value.length === 0 && !hasAbout.value
})

// Formulaires. Sans `editable`, l'utilisateur consulte seulement.
const target = ref<EditTarget>()
const contribution = ref<ContributionTarget>()
const person = computed(() => details.value?.editable?.[0])
const recordOf = (familyId: number | undefined) =>
  familyId === undefined ? person.value : details.value?.editable?.find(({ recordId }) => recordId === familyId)
function editEvent({ familyId, at }: PersonDetails['events'][number]) {
  const record = recordOf(familyId)
  const input = record?.events.find((one) => one.at === at)?.input
  if (mayPropose.value) {
    if (record && input) contribution.value = { kind: 'new', title: 'Proposer une correction', ...(person.value && { record: person.value }), content: contributedEvent(props.tree, props.personId, record.recordId, input, input) }
  } else if (record && at !== undefined) target.value = { kind: 'event', record, at, input }
}
/** Demandé avant l'arrivée des détails : le formulaire s'ouvre dès qu'ils sont là. */
let awaited: (() => void) | undefined
const editIdentity = () => {
  if (!person.value) return void (awaited = editIdentity)
  if (mayPropose.value) {
    const { names: [main], sex } = person.value
    contribution.value = { kind: 'new', title: 'Proposer un nom', content: { kind: 'identity', person: { id: props.personId }, given: main?.given ?? '', surname: main?.surname ?? '', nickname: main?.nickname ?? '', sex } }
  } else target.value = { kind: 'identity', record: person.value }
}
watch(person, () => {
  if (!person.value) return
  const open = awaited
  awaited = undefined
  open?.()
})
const editNotes = () => {
  if (!person.value) return void (awaited = editNotes)
  if (mayPropose.value) contribution.value = { kind: 'new', title: 'Proposer une note', content: { kind: 'note', person: { id: props.personId }, text: '' } }
  else target.value = { kind: 'notes', record: person.value }
}
const addEvent = () => {
  const records = details.value?.editable
  if (!records) return void (awaited = addEvent)
  if (mayPropose.value) contribution.value = { kind: 'new-event', personId: props.personId, records }
  else target.value = { kind: 'new-event', records }
}
const sources = ref<CitationsTarget>()
const { save } = useEditing(() => props.tree.treeId)
const toast = useToast()
const inputOf = ({ familyId, at }: PersonDetails['events'][number]) => recordOf(familyId)?.events.find((one) => one.at === at)
function citeEvent(event: PersonDetails['events'][number]) {
  const [record, found] = [recordOf(event.familyId), inputOf(event)]
  if (record && found) sources.value = { record, at: found.at, citations: found.citations, label: event.label }
}
function citePerson() {
  if (person.value) sources.value = { record: person.value, at: null, citations: person.value.citations, label: 'Cette personne' }
}
async function prefer({ familyId, at }: PersonDetails['events'][number]) {
  const record = recordOf(familyId)
  if (!record || at === undefined) return
  try {
    await save(record, { kind: 'prefer-event', at })
  } catch (cause) {
    toast.add(errorNotice(cause))
  }
}
const gallery = useTemplateRef('gallery')
const family = useTemplateRef('family')
defineExpose({ editIdentity, addEvent, editNotes, addPhoto: () => gallery.value?.add(), addRelative: (one: RelativeTarget) => family.value?.add(one) })

const broken = reactive(new Set<string>())
function imagesOf(one: PersonDetails): Media[] {
  // Dans l'ordre de la page.
  const parts = [...one.names, ...one.events, ...one.unions, one.about]
  const all = [...one.about.media.filter(isPhoto), ...parts.flatMap(({ media, citations, notes }) => [
    ...notes.flatMap((note) => note.citations.flatMap((citation) => citation.media)),
    ...media,
    ...citations.flatMap((citation) => citation.media),
  ])]
  // Une même image est souvent citée par plusieurs informations.
  const unique = new Map(all.map((media) => [mediaKey(media), media]))
  return [...unique].flatMap(([key, media]) => (media.state === 'stored' && media.kind === 'image' && !broken.has(key) ? [media] : []))
}
const images = computed(() => (details.value ? imagesOf(details.value) : []))
const shown = ref<Media>()
provide(GALLERY, {
  open: (media) => {
    shown.value = media
  },
  broken,
})
watch([() => props.tree, () => props.personId], () => {
  broken.clear()
  shown.value = undefined
})
watch(() => props.personId, () => {
  awaited = undefined
  target.value = contribution.value = sources.value = reviewing.value = undefined
})
</script>

<template>
  <div class="space-y-6">
    <SectionTabs v-if="hasTabs" label="Parties de la fiche" :tabs="tabs" class="lg:hidden" />
    <DraftNotice v-if="count > 0" :proposals="waiting" @review="reviewing = personId" />
    <DraftDialog v-if="count > 0" v-model:person-id="reviewing" :tree="tree" :drawn="drawn" :draft="draft" />

    <!-- Une colonne sur téléphone, dans l'ordre des raccourcis. Deux sur ordinateur : sa vie, puis ses proches. -->
    <div class="flex flex-col gap-10 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start md:gap-5">
      <div class="contents lg:block lg:space-y-5">
        <section id="vie" aria-labelledby="life-title" class="order-1 min-w-0 space-y-6 page-card">
          <div class="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 id="life-title" class="text-lg font-semibold text-highlighted">Sa vie</h3>
            <UButton v-if="person" color="neutral" variant="ghost" icon="i-lucide-plus" class="-mr-2.5" @click="addEvent">{{ mayPropose ? 'Proposer un événement' : 'Ajouter un événement' }}</UButton>
          </div>
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: retry }]" />
          <div v-else-if="!details" class="appear-late space-y-4" aria-label="Chargement des détails" role="status">
            <USkeleton v-for="width in ['w-1/2', 'w-2/3', 'w-1/3']" :key="width" class="h-5" :class="width" />
          </div>
          <template v-else>
            <p v-if="isHidden" class="flex max-w-prose gap-3 rounded-lg bg-elevated px-4 py-3 text-sm text-toned">
              <UIcon name="i-lucide-eye-off" class="mt-0.5 size-4 shrink-0" /> Cette personne est présumée vivante. Le propriétaire de l’arbre a choisi de ne pas montrer ses informations.
            </p>
            <p v-else-if="details.isPartial" class="flex max-w-prose gap-3 rounded-lg bg-elevated px-4 py-3 text-sm text-toned">
              <UIcon name="i-lucide-eye-off" class="mt-0.5 size-4 shrink-0" /> Certaines informations ne sont pas montrées, parce qu’elles concernent aussi une personne {{ isBranch ? 'en dehors de la branche partagée, ou une personne vivante masquée' : 'vivante' }}.
            </p>
            <p v-else-if="isEmpty" class="text-muted">Cette fiche ne contient aucune autre information.</p>
            <p v-else-if="steps.length === 0" class="text-muted">Aucun événement connu.</p>

            <ol v-if="steps.length > 0">
              <template v-for="(step, position) in steps" :key="position">
                <EventItem v-if="step.kind === 'event'" :tree="tree" :event="step.event" :partner-ids="partnersOf(step.event.familyId)" :can-edit="mayPropose ? inputOf(step.event) !== undefined : step.event.at !== undefined" :can-cite="mayModify && inputOf(step.event) !== undefined" :is-proposal="mayPropose" @edit="editEvent(step.event)" @cite="citeEvent(step.event)" @prefer="prefer(step.event)" />
                <ChildBirth v-else :tree="tree" :step="step" />
              </template>
            </ol>

            <section v-if="names.length > 0" aria-label="Noms" class="space-y-3">
              <div v-for="(name, position) in names" :key="position" class="space-y-2">
                <p class="text-default">
                  <span class="text-muted">{{ name.label ?? 'Nom' }} : </span>{{ name.text }}<span v-if="name.nickname">, dit « {{ name.nickname }} »</span>
                </p>
                <AttachmentList :tree-id="tree.treeId" :content="name" />
              </div>
            </section>
          </template>
        </section>

        <section v-if="details && hasActs" id="actes" aria-labelledby="acts-title" class="order-4 min-w-0 space-y-4 page-card">
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 id="acts-title" class="text-lg font-semibold text-highlighted">Actes et notes</h3>
            <UButton v-if="person && mayPropose" color="neutral" variant="ghost" icon="i-lucide-plus" class="-mr-2.5" @click="editNotes">Proposer une note</UButton>
            <div v-else-if="person" class="-mx-2.5 flex flex-wrap">
              <UButton color="neutral" variant="ghost" :icon="person.notes.length > 0 ? 'i-lucide-pencil' : 'i-lucide-plus'" @click="editNotes">{{ person.notes.length > 0 ? 'Modifier les notes' : 'Ajouter une note' }}</UButton>
              <UButton color="neutral" variant="ghost" icon="i-lucide-book-open-text" @click="citePerson">{{ person.citations.length > 0 ? 'Modifier les sources' : 'Citer un acte' }}</UButton>
            </div>
          </div>
          <ul v-if="eventActs.length > 0" aria-label="Actes cités" class="space-y-2">
            <li v-for="act in eventActs" :key="act.actId ?? act.title">
              <component
                :is="act.actId !== undefined && maySeeActs ? RouterLink : 'div'" v-bind="act.actId !== undefined && maySeeActs ? { to: { name: 'act', params: { treeId: tree.treeId, actId: act.actId } } } : {}"
                class="group flex items-center gap-3 rounded-lg bg-default px-3 py-2.5 ring ring-default focus-visible:outline-2 focus-visible:outline-primary" :class="act.actId !== undefined && maySeeActs && 'hover:ring-primary'"
              >
                <UIcon name="i-lucide-file-text" class="size-5 shrink-0 text-muted" />
                <span class="min-w-0 flex-1">
                  <span class="block font-medium break-words text-highlighted">{{ act.uses.join(', ') }}</span>
                  <span class="block text-sm break-words text-muted">{{ [act.title, ...act.pages].join(', ') }}</span>
                </span>
                <UIcon v-if="act.actId !== undefined && maySeeActs" name="i-lucide-chevron-right" class="size-4 shrink-0 text-dimmed" />
              </component>
            </li>
          </ul>
          <AttachmentList v-if="about" :tree-id="tree.treeId" :content="about" />
          <section v-for="union in details.unions" :key="union.familyId">
            <h4 class="mb-2 font-semibold text-highlighted">
              Union<template v-for="id in partnersOf(union.familyId)" :key="id"> avec <PersonLink :tree="tree" :person-id="id" /></template>
            </h4>
            <AttachmentList :tree-id="tree.treeId" :content="union" />
          </section>
        </section>
      </div>

      <div class="contents lg:block lg:space-y-5">
        <div id="famille" class="order-2 min-w-0 space-y-8 page-card">
          <PersonFamily ref="family" :tree="tree" :drawn="drawn" :person-id="personId" :can-modify="mayModify" :can-propose="mayPropose" @review="reviewing = $event" />
          <section v-if="details && details.associates.length + details.appearances.length > 0">
            <h3 class="mb-3 text-lg font-semibold text-highlighted">Autres personnes liées</h3>
            <ul class="space-y-1.5 text-default">
              <li v-for="(associate, position) in details.associates" :key="position">
                <span class="text-muted">{{ associate.role }} : </span>
                <PersonLink v-if="associate.personId !== undefined" :tree="tree" :person-id="associate.personId" />
                <span v-if="associate.name"> {{ associate.name }}</span>
              </li>
              <li v-for="(appearance, position) in details.appearances" :key="`c${position}`">
                Citation dans la fiche de
                <template v-for="(id, rank) in appearance.personIds" :key="id"><template v-if="rank > 0"> et </template><PersonLink :tree="tree" :person-id="id" /></template>
                <span class="text-muted">
                  ({{ appearance.role.toLowerCase() }}<template v-if="appearance.event">, {{ appearance.event.toLowerCase() }}</template><template v-if="appearance.date">, {{ formatDate(appearance.date) }}</template>)
                </span>
              </li>
            </ul>
          </section>
          <PersonLinks :tree-id="tree.treeId" :person-id="personId" />
        </div>

        <PersonPhotos v-if="details && hasPhotos" id="photos" ref="gallery" class="order-3 min-w-0 page-card" :tree="tree" :person-id="personId" :details="details" :photos="photos" :record="mayModify ? person : undefined" />

        <div id="recherche" class="order-5 min-w-0 space-y-8 empty:hidden page-card">
          <PersonDuplicates :tree="tree" :person-id="personId" />
          <PersonChecks :tree="tree" :person-id="personId" />
          <PersonGaps :tree="tree" :person-id="personId" />
          <section v-if="periods.length > 0" aria-label="Périodes probables">
            <h3 class="text-lg font-semibold text-highlighted">Périodes probables</h3>
            <p class="mb-4 text-sm text-muted">Quand chercher, d’après les dates de ses proches et de ses propres actes.</p>
            <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <li v-for="{ field, period } in periods" :key="field" class="rounded-lg border border-default p-4">
                <h4 class="mb-1 text-sm text-muted">{{ FIELD_LABELS[field] }}</h4>
                <PeriodClues :tree="tree" :period="period" />
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
    <ContributionEditor v-if="mayPropose" v-model:target="contribution" :tree="tree" />
    <template v-if="mayModify">
      <CitationsEditor v-model:target="sources" :tree="tree" :person-id="personId" />
      <RecordEditor v-model:target="target" :tree="tree" :partners-of="partnersOf" />
    </template>
    <MediaViewer v-model:current="shown" :tree-id="tree.treeId" :images="images" />
  </div>
</template>
