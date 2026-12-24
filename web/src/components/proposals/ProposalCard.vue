<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { isWebAddress } from '../../../../core/edit/acts.ts'
import { SIDE_LABELS } from '../../../../core/research/cases.ts'
import { confidenceLabel } from '../../../../core/text/labels.ts'
import type { ProposalView } from '../../../../core/proposals/proposals.ts'
import { mediaUrl, proofUrl } from '../../api.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { formatDate, plural } from '../../data/trees.ts'
import ActImages from '../acts/ActImages.vue'
import ActPdf from '../acts/ActPdf.vue'
import ChangedRecords from '../editor/ChangedRecords.vue'
import MediaList from '../acts/MediaList.vue'
import NoteText from '../person/NoteText.vue'
import PersonLink from '../person/PersonLink.vue'
import ProofAdder from './ProofAdder.vue'

/** Une proposition : ce qu'elle changerait, pourquoi, d'après quoi, et de quoi la trancher. */
const props = defineProps<{ tree: LoadedTree; view: ProposalView; isBusy: boolean; /** Elle est à l'utilisateur : il la modifie ou la retire, sans la trancher. */ isMine?: boolean; /** Dit d'où elle vient, quand rien autour ne le dit. */ hasOrigin?: boolean; /** Elle occupe tout l'écran, l'acte à côté et les boutons toujours en bas. */ isFull?: boolean; /** Séance ou proche d'où elle vient, en plein écran. */ origin?: string | undefined }>()
defineSlots<{ pass?: () => unknown }>()
const emit = defineEmits<{ accept: []; correct: []; refuse: []; reopen: []; attached: [] }>()

const isPending = computed(() => props.view.state === 'pending')
/** Hypothèse ou indice : la proposition complète un dossier d'énigme, pas l'arbre. */
const lead = computed(() => {
  const { content } = props.view.proposal
  return content.kind === 'hypothesis' || content.kind === 'clue' ? content : undefined
})
const clue = computed(() => (lead.value?.kind === 'clue' ? lead.value : undefined))
/** Retirer une note ne s'appuie pas sur un acte : son motif suffit. */
const isRemoval = computed(() => props.view.proposal.content.kind === 'remove-note')
const isHypothesis = computed(() => props.view.proposal.content.kind !== 'act' && !isRemoval.value && !lead.value && (props.view.proposal.source === null || props.view.proposal.quality === '0'))
const mayAccept = computed(() => isPending.value && !props.view.isStale && props.view.problem === '')
/** Images et PDF de la source, déjà dans l'arbre ou joints à la proposition qui l'ajoute. */
const proofs = computed(() => [
  ...(props.view.source?.media ?? []).flatMap((one) => (one.state === 'stored' && one.kind !== 'other' ? [{ kind: one.kind, url: mediaUrl(props.tree.treeId, one), title: one.title }] : [])),
  ...props.view.files.map((one) => ({ kind: one.kind, url: proofUrl(props.tree.treeId, one), title: 'Acte joint à la proposition' })),
])
const images = computed(() => proofs.value.filter(({ kind }) => kind === 'image'))
const pdfs = computed(() => proofs.value.filter(({ kind }) => kind === 'pdf'))
const files = computed(() => props.view.source?.media.filter(({ kind, state }) => kind === 'other' || state !== 'stored') ?? [])
/** La source qui prouve. Pour un acte proposé, ses champs sont déjà dans l'avant et l'après. */
const source = computed(() => (props.view.proposal.content.kind === 'act' ? null : props.view.source))
const act = computed(() => (props.view.proposal.content.kind === 'act' ? props.view.proposal.content.fields : undefined))
/** Une transcription ajoutée se lit plus bas, en entier : elle ne se répète pas ici. */
const records = computed(() => (act.value?.transcription
  ? props.view.records.map((one) => ({ ...one, lines: one.lines.filter(({ label, before }) => label !== 'Transcription' || before !== undefined) }))
  : props.view.records))
/** Ce qui manque pour lire la preuve avant de décider. */
const gap = computed(() => {
  if (!isPending.value || isRemoval.value || proofs.value.length > 0) return ''
  if (act.value || source.value) return 'L’image de l’acte n’est pas jointe.'
  if (lead.value) return clue.value && !clue.value.reference && !clue.value.link ? 'Claude ne dit pas où il a lu cet indice.' : ''
  return props.view.from === 'claude' ? 'Claude ne cite aucune source.' : ''
})
const facts = computed(() => {
  const { proposal } = props.view
  if (!source.value) return []
  const { repository, callNumber, register, view } = source.value.fields
  return [
    { label: 'Page', value: proposal.page }, { label: 'Dépôt', value: repository }, { label: 'Cote', value: callNumber }, { label: 'Registre', value: register }, { label: 'Vue', value: view },
    { label: 'Confiance', value: confidenceLabel(proposal.quality) },
  ].filter(({ value }) => value)
})
const link = computed(() => (clue.value?.link ? clue.value.link : isWebAddress((act.value ?? source.value?.fields)?.link ?? '') ? (act.value ?? source.value!.fields).link : undefined))
// En plein écran sur un téléphone, le texte et l'acte se lisent chacun son tour.
const side = ref<'text' | 'act'>('text')
const text = useTemplateRef('text')
watch(() => props.view.id, () => {
  side.value = 'text'
  text.value?.scrollTo(0, 0)
})
const acceptLabel = computed(() => (props.view.needs.length > 0 ? `Valider avec ${props.view.needs.length === 1 ? 'celle' : `les ${props.view.needs.length}`} dont elle dépend` : 'Valider'))
const STATES = { accepted: 'Validée', refused: 'Refusée', withdrawn: 'Retirée', pending: '' } as const
</script>

<template>
  <article class="outline-none" :class="isFull ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-4 scroll-mt-32 scroll-mb-4 p-4 sm:p-5'" tabindex="-1" :aria-label="view.title">
    <header class="space-y-2">
      <p v-if="origin" class="truncate text-sm text-muted">{{ origin }}</p>
      <p v-if="isHypothesis || view.isStale || view.needs.length > 0 || !isPending" class="flex flex-wrap gap-2">
        <UBadge v-if="!isPending" variant="subtle" :color="view.state === 'accepted' ? 'success' : 'neutral'">{{ STATES[view.state] }}<template v-if="view.isCorrected">, corrigée</template><template v-if="view.decidedAt !== null"> le {{ formatDate(view.decidedAt) }}</template></UBadge>
        <UBadge v-if="isHypothesis" variant="subtle" color="warning" icon="i-lucide-circle-help">Hypothèse</UBadge>
        <UBadge v-if="view.isStale" variant="subtle" color="error" icon="i-lucide-clock-alert">Périmée</UBadge>
        <UBadge v-if="view.needs.length > 0" variant="subtle" color="neutral" icon="i-lucide-link">Dépend d’une autre</UBadge>
      </p>
      <h3 class="text-lg font-semibold break-words text-highlighted">{{ view.title }}</h3>
      <p v-if="hasOrigin" class="text-sm text-muted">{{ view.from === 'claude' ? 'Proposée par Claude' : 'Proposée par un proche' }}</p>
    </header>

    <UAlert v-if="view.problem" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="view.problem" />
    <UAlert v-else-if="view.isStale" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="`L’arbre a changé depuis cette proposition. Relis ce qu’elle changerait aujourd’hui : ${isMine ? 'modifie-la ou retire-la' : 'corrige-la ou refuse-la'}.`" />

    <div v-if="isFull && proofs.length > 0" class="grid grid-cols-2 gap-1 rounded-lg bg-elevated p-1 lg:hidden" role="group" aria-label="À lire">
      <UButton block size="sm" color="neutral" :variant="side === 'text' ? 'solid' : 'ghost'" :aria-pressed="side === 'text'" @click="side = 'text'">Proposition</UButton>
      <UButton block size="sm" color="neutral" :variant="side === 'act' ? 'solid' : 'ghost'" :aria-pressed="side === 'act'" @click="side = 'act'">Acte</UButton>
    </div>
    <div class="grid gap-5" :class="[isFull ? 'min-h-0 flex-1 grid-rows-1' : 'items-start', proofs.length > 0 && 'lg:grid-cols-2']">
      <div ref="text" class="min-w-0 space-y-4" :class="isFull && ['overflow-y-auto pb-4 lg:pr-2', proofs.length === 0 ? 'max-w-3xl' : side === 'act' && 'max-lg:hidden']">
        <ChangedRecords v-if="records.length > 0" is-draft :tree="tree" :records="records" />
        <div v-if="lead" class="space-y-2 text-sm">
          <p v-if="view.dossier" class="break-words text-default"><span class="text-muted">Énigme : </span><RouterLink :to="{ name: 'case', params: { treeId: tree.treeId, caseId: view.dossier.id } }" class="rounded-sm font-medium text-highlighted underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary">{{ view.dossier.question }}</RouterLink></p>
          <!-- Un texte court est déjà dans le titre. -->
          <NoteText v-if="lead.text && !view.title.endsWith(lead.text)" :text="lead.text" />
          <p v-if="view.dossier?.personId !== undefined && tree.personOf.has(view.dossier.personId)"><span class="text-muted">Personne désignée : </span><PersonLink :tree="tree" :person-id="view.dossier.personId" /></p>
          <ul v-if="view.dossier && view.dossier.weights.length > 0" class="space-y-1" aria-label="Ce qu’il change">
            <li v-for="(weight, rank) in view.dossier.weights" :key="rank" class="flex items-start gap-2"><UBadge :color="weight.side === 'for' ? 'success' : 'error'" variant="subtle">{{ SIDE_LABELS[weight.side] }}</UBadge><span class="min-w-0 break-words text-default">{{ weight.text }}</span></li>
          </ul>
          <p v-if="clue?.reference" class="break-words text-default"><span class="text-muted">Lu dans : </span>{{ clue.reference }}</p>
        </div>
        <div v-if="view.proposal.reason">
          <h4 class="text-sm text-muted">Pourquoi</h4>
          <NoteText :text="view.proposal.reason" />
        </div>
        <div v-if="source" class="space-y-2 text-sm">
          <h4 class="text-muted">D’après</h4>
          <p class="break-words text-default">
            <RouterLink v-if="source.actId !== undefined" :to="{ name: 'act', params: { treeId: tree.treeId, actId: source.actId } }" class="rounded-sm font-medium text-highlighted underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary">{{ source.fields.title || 'Source sans titre' }}</RouterLink>
            <template v-else>{{ source.fields.title }} <span class="text-muted">(proposée aussi)</span></template>
          </p>
          <dl v-if="facts.length > 0" class="flex flex-wrap gap-x-4 gap-y-1">
            <div v-for="fact in facts" :key="fact.label"><dt class="inline text-muted">{{ fact.label }} : </dt><dd class="inline break-words text-default">{{ fact.value }}</dd></div>
          </dl>
          <blockquote v-if="source.fields.transcription" class="border-l-2 border-default pl-3"><NoteText :text="source.fields.transcription" /></blockquote>
        </div>
        <div v-if="act?.transcription" class="space-y-1">
          <h4 class="text-sm text-muted">Transcription</h4>
          <blockquote class="border-l-2 border-default pl-3"><NoteText :text="act.transcription" /></blockquote>
        </div>
        <p v-if="gap" class="flex items-start gap-1.5 text-sm text-default"><UIcon name="i-lucide-image-off" class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />{{ gap }}</p>
        <div v-if="link || (view.attachTo !== undefined && !isMine)" class="flex flex-wrap gap-2">
          <UButton v-if="link" color="neutral" variant="subtle" size="sm" icon="i-lucide-external-link" :href="link" target="_blank" rel="noopener noreferrer">Voir en ligne</UButton>
          <ProofAdder v-if="view.attachTo !== undefined && !isMine" :key="view.id" :tree-id="tree.treeId" :proposal-id="view.attachTo" @added="emit('attached')" />
        </div>
        <MediaList v-if="files.length > 0" :tree-id="tree.treeId" :media="files" />
        <p v-if="view.needs.length > 0" class="text-sm text-default">
          <span class="text-muted">S’appuie sur : </span>{{ view.needs.map(({ title }) => title).join(' ; ') }}.
        </p>
        <p v-if="view.neededBy > 0" class="text-sm text-muted">{{ plural(view.neededBy, 'autre proposition s’appuie', 'autres propositions s’appuient') }} dessus.</p>
        <p v-if="view.refusal" class="text-sm"><span class="text-muted">Motif du refus : </span><span class="break-words whitespace-pre-line text-default">{{ view.refusal }}</span></p>
      </div>
      <div v-if="proofs.length > 0" class="min-w-0" :class="isFull ? ['flex min-h-0 flex-col gap-4 overflow-y-auto p-px', side === 'text' && 'max-lg:hidden'] : 'space-y-4'">
        <ActImages v-if="images.length > 0" :key="images[0]!.url" :images="images" :class="isFull ? 'min-h-64 flex-1' : 'h-[55vh] lg:h-120'" />
        <ActPdf v-for="one in pdfs" :key="one.url" :url="one.url" :class="isFull ? 'min-h-64 flex-1' : 'h-[55vh] lg:h-120'" />
      </div>
    </div>

    <!-- Les boutons ne changent pas de place d'une proposition à l'autre. -->
    <footer v-if="isFull && isPending" class="flex shrink-0 flex-wrap items-center gap-2 border-t border-default py-3">
      <UButton color="neutral" variant="subtle" size="lg" icon="i-lucide-x" class="justify-center max-sm:flex-1" :disabled="isBusy" @click="emit('refuse')">Refuser<UKbd class="max-lg:hidden pointer-coarse:hidden" aria-hidden="true">R</UKbd></UButton>
      <UButton v-if="view.isCorrectable" color="neutral" variant="subtle" size="lg" icon="i-lucide-pencil" class="justify-center max-sm:flex-1" :disabled="isBusy" @click="emit('correct')">Corriger<UKbd class="max-lg:hidden pointer-coarse:hidden" aria-hidden="true">C</UKbd></UButton>
      <slot name="pass" />
      <UButton v-if="mayAccept" size="lg" icon="i-lucide-check" class="justify-center max-sm:order-first max-sm:basis-full sm:ml-auto sm:min-w-44" :loading="isBusy" @click="emit('accept')">{{ acceptLabel }}<UKbd class="max-lg:hidden pointer-coarse:hidden" aria-hidden="true">V</UKbd></UButton>
      <p v-else class="text-sm text-muted max-sm:order-first max-sm:basis-full sm:ml-auto">Elle ne peut pas être validée telle quelle.</p>
    </footer>
    <footer v-else-if="isPending && isMine" class="flex flex-wrap gap-2">
      <UButton v-if="view.isCorrectable" color="neutral" variant="subtle" icon="i-lucide-pencil" @click="emit('correct')">Modifier</UButton>
      <UButton color="neutral" variant="ghost" icon="i-lucide-x" @click="emit('refuse')">Retirer</UButton>
    </footer>
    <footer v-else-if="isPending" class="flex flex-wrap gap-2">
      <UButton v-if="mayAccept" icon="i-lucide-check" :loading="isBusy" @click="emit('accept')">{{ acceptLabel }}</UButton>
      <UButton v-if="view.isCorrectable" color="neutral" variant="subtle" icon="i-lucide-pencil" :disabled="isBusy" @click="emit('correct')">Corriger</UButton>
      <UButton color="neutral" variant="ghost" icon="i-lucide-x" :disabled="isBusy" @click="emit('refuse')">Refuser</UButton>
    </footer>
    <footer v-else-if="view.state === 'refused' && !isMine"><UButton color="neutral" variant="subtle" size="sm" icon="i-lucide-undo-2" :loading="isBusy" @click="emit('reopen')">Remettre à valider</UButton></footer>
  </article>
</template>
