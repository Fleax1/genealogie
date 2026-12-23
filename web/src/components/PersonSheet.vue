<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, provide, reactive, ref, useTemplateRef, watch } from 'vue'
import { formatDate } from '../../../core/date-format.ts'
import type { Attachments, Media, PersonDetails } from '../../../core/person-details.ts'
import { FIELD_LABELS } from '../../../core/missing.ts'
import { PERIOD_FIELDS } from '../../../core/periods.ts'
import { GALLERY, mediaKey } from '../media-viewer.ts'
import { useMissing } from '../missing.ts'
import { contributedEvent } from '../../../core/contribution.ts'
import { canModify, canPropose } from '../../../core/sharing.ts'
import { proposalsAbout } from '../../../core/drafts.ts'
import { useDrawnTree } from '../drafts.ts'
import { useEditing, type ContributionTarget, type EditTarget } from '../editing.ts'
import { usePersonDetails, type LoadedTree } from '../tree-data.ts'
import { messageOf, useTrees } from '../trees.ts'
import AttachmentList from './AttachmentList.vue'
import CitationsEditor, { type CitationsTarget } from './CitationsEditor.vue'
import ContributionEditor from './ContributionEditor.vue'
import EventItem from './EventItem.vue'
import MediaViewer from './MediaViewer.vue'
import PeriodClues from './PeriodClues.vue'
import DraftDialog from './DraftDialog.vue'
import DraftNotice from './DraftNotice.vue'
import PersonChecks from './PersonChecks.vue'
import PersonDuplicates from './PersonDuplicates.vue'
import PersonFamily from './PersonFamily.vue'
import PersonGaps from './PersonGaps.vue'
import PersonPhotos from './PersonPhotos.vue'
import PersonLinks from './PersonLinks.vue'
import PersonLink from './PersonLink.vue'
import RecordEditor from './RecordEditor.vue'

/** Contenu d'une fiche. La famille vient de l'arbre déjà chargé ; le reste arrive juste après. */
const props = defineProps<{ tree: LoadedTree; personId: number }>()
/** Ce qui est proposé sur elle. */
const { tree: drawnTree, draft, count } = useDrawnTree(() => props.tree.treeId)
const drawn = computed(() => drawnTree.value ?? props.tree)
const waiting = computed(() => (draft.value ? proposalsAbout(draft.value, props.personId) : []))
const reviewing = ref<number>()
const { details, error, retry } = usePersonDetails(() => props.tree, () => props.personId)

const { trees } = useTrees()
const mayModify = computed(() => trees.value.some(({ id, access }) => id === props.tree.treeId && canModify(access)))
/** Un proche propose, avec les mêmes boutons : rien n'est écrit dans la fiche. */
const mayPropose = computed(() => trees.value.some(({ id, access }) => id === props.tree.treeId && canPropose(access)))

const { periodsOf } = useMissing(() => props.tree.treeId)
const periods = computed(() => {
  const found = periodsOf.value?.(props.personId) ?? {}
  return PERIOD_FIELDS.flatMap((field) => (found[field] ? [{ field, period: found[field] }] : []))
})

const isBranch = computed(() => trees.value.some(({ id, access }) => id === props.tree.treeId && access.branch !== undefined))

const partnersOf = (familyId: number | undefined) =>
  (props.tree.unions.get(props.personId) ?? []).find(({ id }) => id === familyId)?.partners.filter((id) => id !== props.personId) ?? []

/** Noms qui apportent quelque chose de plus que le titre de la fiche. */
const names = computed(
  () => details.value?.names.filter((name, position) => position > 0 || name.nickname || name.label || size(name) > 0) ?? [],
)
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
    if (record && input) contribution.value = { kind: 'new', title: 'Proposer une correction', content: contributedEvent(props.tree, props.personId, record.recordId, input, input) }
  } else if (record && at !== undefined) target.value = { kind: 'event', record, at, input }
}
/** Demandé avant l'arrivée des détails : le formulaire s'ouvre dès qu'ils sont là. */
const isAwaited = ref(false)
const editIdentity = () => {
  isAwaited.value = !person.value
  if (!person.value) return
  if (mayPropose.value) {
    const { names: [main], sex } = person.value
    contribution.value = { kind: 'new', title: 'Proposer un nom', content: { kind: 'identity', person: { id: props.personId }, given: main?.given ?? '', surname: main?.surname ?? '', nickname: main?.nickname ?? '', sex } }
  } else target.value = { kind: 'identity', record: person.value }
}
watch(person, () => {
  if (isAwaited.value) editIdentity()
})
const editNotes = () => {
  if (mayPropose.value) contribution.value = { kind: 'new', title: 'Proposer une note', content: { kind: 'note', person: { id: props.personId }, text: '' } }
  else if (person.value) target.value = { kind: 'notes', record: person.value }
}
const addEvent = () => {
  const records = details.value?.editable
  if (!records) return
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
    toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}
const gallery = useTemplateRef('gallery')
defineExpose({ editIdentity, addPhoto: () => gallery.value?.add() })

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
  isAwaited.value = false
  target.value = contribution.value = sources.value = reviewing.value = undefined
})
</script>

<template>
  <div class="space-y-10">
    <DraftNotice v-if="count > 0" :proposals="waiting" @review="reviewing = personId" />
    <PersonFamily :tree="tree" :drawn="drawn" :person-id="personId" :can-modify="mayModify" :can-propose="mayPropose" @review="reviewing = $event" />
    <DraftDialog v-if="count > 0" v-model:person-id="reviewing" :tree="tree" :drawn="drawn" :draft="draft" />

    <PersonLinks :tree-id="tree.treeId" :person-id="personId" />
    <PersonDuplicates :tree="tree" :person-id="personId" />
    <PersonChecks :tree="tree" :person-id="personId" />
    <PersonGaps :tree="tree" :person-id="personId" />

    <section v-if="periods.length > 0" aria-label="Périodes probables">
      <h3 class="text-lg font-semibold text-highlighted">Périodes probables</h3>
      <p class="mb-4 text-sm text-muted">Quand chercher, d’après les dates de ses proches et de ses propres actes.</p>
      <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="{ field, period } in periods" :key="field" class="rounded-lg border border-default p-4">
          <h4 class="mb-1 text-sm text-muted">{{ FIELD_LABELS[field] }}</h4>
          <PeriodClues :tree="tree" :period="period" />
        </li>
      </ul>
    </section>

    <div class="min-w-0 space-y-8">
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

        <PersonPhotos v-if="photos.length > 0 || (person && mayModify)" ref="gallery" :tree="tree" :person-id="personId" :details="details" :photos="photos" :record="mayModify ? person : undefined" />

        <section v-if="names.length > 0" aria-label="Noms" class="space-y-3">
          <div v-for="(name, position) in names" :key="position" class="space-y-2">
            <p class="text-default">
              <span class="text-muted">{{ name.label ?? 'Nom' }} : </span>{{ name.text }}<span v-if="name.nickname">, dit « {{ name.nickname }} »</span>
            </p>
            <AttachmentList :tree-id="tree.treeId" :content="name" />
          </div>
        </section>

        <section v-if="details.events.length > 0 || person">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 class="text-lg font-semibold text-highlighted">Événements</h3>
            <UButton v-if="person" color="neutral" variant="subtle" icon="i-lucide-plus" @click="addEvent">{{ mayPropose ? 'Proposer un événement' : 'Ajouter un événement' }}</UButton>
          </div>
          <ol>
            <EventItem v-for="(event, position) in details.events" :key="position" :tree="tree" :event="event" :partner-ids="partnersOf(event.familyId)" :can-edit="mayPropose ? inputOf(event) !== undefined : event.at !== undefined" :can-cite="mayModify && inputOf(event) !== undefined" :is-proposal="mayPropose" @edit="editEvent(event)" @cite="citeEvent(event)" @prefer="prefer(event)" />
          </ol>
        </section>

        <section v-for="union in details.unions" :key="union.familyId">
          <h3 class="mb-3 text-lg font-semibold text-highlighted">
            Union<template v-for="id in partnersOf(union.familyId)" :key="id"> avec <PersonLink :tree="tree" :person-id="id" /></template>
          </h3>
          <AttachmentList :tree-id="tree.treeId" :content="union" />
        </section>

        <section v-if="details.associates.length + details.appearances.length > 0">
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

        <section v-if="hasAbout || person">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 class="text-lg font-semibold text-highlighted">Notes et sources</h3>
            <UButton v-if="person && mayPropose" color="neutral" variant="subtle" icon="i-lucide-plus" @click="editNotes">Proposer une note</UButton>
            <div v-else-if="person" class="flex flex-wrap gap-2">
              <UButton color="neutral" variant="subtle" :icon="person.notes.length > 0 ? 'i-lucide-pencil' : 'i-lucide-plus'" @click="editNotes">{{ person.notes.length > 0 ? 'Modifier les notes' : 'Ajouter une note' }}</UButton>
              <UButton color="neutral" variant="subtle" icon="i-lucide-book-open-text" @click="citePerson">{{ person.citations.length > 0 ? 'Modifier les sources' : 'Citer un acte' }}</UButton>
            </div>
          </div>
          <AttachmentList v-if="about" :tree-id="tree.treeId" :content="about" />
        </section>
      </template>
    </div>
    <ContributionEditor v-if="mayPropose" v-model:target="contribution" :tree="tree" />
    <template v-if="mayModify">
      <CitationsEditor v-model:target="sources" :tree="tree" :person-id="personId" />
      <RecordEditor v-model:target="target" :tree="tree" :partners-of="partnersOf" />
    </template>
    <MediaViewer v-model:current="shown" :tree-id="tree.treeId" :images="images" />
  </div>
</template>
