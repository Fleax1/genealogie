<script setup lang="ts">
import { computed } from 'vue'
import { isWebAddress } from '../../../core/acts.ts'
import { confidenceLabel } from '../../../core/labels.ts'
import type { ProposalView } from '../../../core/proposals.ts'
import { mediaUrl, proofUrl } from '../api.ts'
import type { LoadedTree } from '../tree-data.ts'
import { formatDate, plural } from '../trees.ts'
import ActImages from './ActImages.vue'
import ActPdf from './ActPdf.vue'
import ChangedRecords from './ChangedRecords.vue'
import MediaList from './MediaList.vue'
import NoteText from './NoteText.vue'
import ProofAdder from './ProofAdder.vue'

/** Une proposition : ce qu'elle changerait, pourquoi, d'après quoi, et de quoi la trancher. */
const props = defineProps<{ tree: LoadedTree; view: ProposalView; isBusy: boolean; /** Elle est à l'utilisateur : il la modifie ou la retire, sans la trancher. */ isMine?: boolean; /** Dit d'où elle vient, quand rien autour ne le dit. */ hasOrigin?: boolean }>()
const emit = defineEmits<{ accept: []; correct: []; refuse: []; reopen: []; attached: [] }>()

const isPending = computed(() => props.view.state === 'pending')
const isHypothesis = computed(() => props.view.proposal.content.kind !== 'act' && (props.view.proposal.source === null || props.view.proposal.quality === '0'))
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
/** Ce qui manque pour lire la preuve avant de décider. */
const gap = computed(() => {
  if (!isPending.value || proofs.value.length > 0) return ''
  if (act.value || source.value) return 'L’image de l’acte n’est pas jointe.'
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
const link = computed(() => (isWebAddress((act.value ?? source.value?.fields)?.link ?? '') ? (act.value ?? source.value!.fields).link : undefined))
const STATES = { accepted: 'Validée', refused: 'Refusée', withdrawn: 'Retirée', pending: '' } as const
</script>

<template>
  <article class="space-y-4 scroll-mt-32 scroll-mb-4 p-4 outline-none sm:p-5" tabindex="-1" :aria-label="view.title">
    <header class="space-y-2">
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

    <div class="grid items-start gap-5" :class="proofs.length > 0 && 'lg:grid-cols-2'">
      <div class="min-w-0 space-y-4">
        <ChangedRecords v-if="view.records.length > 0" is-draft :tree="tree" :records="view.records" />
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
          <ProofAdder v-if="view.attachTo !== undefined && !isMine" :tree-id="tree.treeId" :proposal-id="view.attachTo" @added="emit('attached')" />
        </div>
        <MediaList v-if="files.length > 0" :tree-id="tree.treeId" :media="files" />
        <p v-if="view.needs.length > 0" class="text-sm text-default">
          <span class="text-muted">S’appuie sur : </span>{{ view.needs.map(({ title }) => title).join(' ; ') }}.
        </p>
        <p v-if="view.neededBy > 0" class="text-sm text-muted">{{ plural(view.neededBy, 'autre proposition s’appuie', 'autres propositions s’appuient') }} dessus.</p>
        <p v-if="view.refusal" class="text-sm"><span class="text-muted">Motif du refus : </span><span class="break-words whitespace-pre-line text-default">{{ view.refusal }}</span></p>
      </div>
      <div v-if="proofs.length > 0" class="min-w-0 space-y-4">
        <ActImages v-if="images.length > 0" :images="images" class="h-[55vh] lg:h-120" />
        <ActPdf v-for="one in pdfs" :key="one.url" :url="one.url" class="h-[55vh] lg:h-120" />
      </div>
    </div>

    <footer v-if="isPending && isMine" class="flex flex-wrap gap-2">
      <UButton v-if="view.isCorrectable" color="neutral" variant="subtle" icon="i-lucide-pencil" @click="emit('correct')">Modifier</UButton>
      <UButton color="neutral" variant="ghost" icon="i-lucide-x" @click="emit('refuse')">Retirer</UButton>
    </footer>
    <footer v-else-if="isPending" class="flex flex-wrap gap-2">
      <UButton v-if="mayAccept" icon="i-lucide-check" :loading="isBusy" @click="emit('accept')">{{ view.needs.length > 0 ? `Valider avec ${view.needs.length === 1 ? 'celle' : `les ${view.needs.length}`} dont elle dépend` : 'Valider' }}</UButton>
      <UButton v-if="view.isCorrectable" color="neutral" variant="subtle" icon="i-lucide-pencil" :disabled="isBusy" @click="emit('correct')">Corriger</UButton>
      <UButton color="neutral" variant="ghost" icon="i-lucide-x" :disabled="isBusy" @click="emit('refuse')">Refuser</UButton>
    </footer>
    <footer v-else-if="view.state === 'refused' && !isMine"><UButton color="neutral" variant="subtle" size="sm" icon="i-lucide-undo-2" :loading="isBusy" @click="emit('reopen')">Remettre à valider</UButton></footer>
  </article>
</template>
