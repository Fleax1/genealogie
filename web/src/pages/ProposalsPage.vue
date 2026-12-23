<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { isReady, lineageOf, nextToReview, readyAmong, reviewOrder, type ProposalList, type ProposalSession, type ProposalView } from '../../../core/proposals/proposals.ts'
import { canPropose, isOwner, seesProposals } from '../../../core/sharing/sharing.ts'
import { api } from '../api.ts'
import MissingTree from '../components/research/MissingTree.vue'
import NoteText from '../components/person/NoteText.vue'
import ContributionEditor from '../components/proposals/ContributionEditor.vue'
import ProposalCard from '../components/proposals/ProposalCard.vue'
import ProposalEditor from '../components/proposals/ProposalEditor.vue'
import ProposalQueue from '../components/proposals/ProposalQueue.vue'
import RefusalModal from '../components/proposals/RefusalModal.vue'
import WithdrawModal from '../components/proposals/WithdrawModal.vue'
import { useEditing, type ContributionTarget } from '../data/editing.ts'
import { useTreeData } from '../data/tree-data.ts'
import { errorNotice } from '../ui/notices.ts'
import { formatDate, messageOf, summaryOf, useTrees } from '../data/trees.ts'

/** Ce que Claude et les proches proposent pour un arbre. Rien n'y entre sans une décision prise ici. Un proche n'y lit que les siennes. */
const { put, refresh } = useTrees()
const toast = useToast()
const route = useRoute()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const mayRead = computed(() => summary.value !== undefined && seesProposals(summary.value.access))
const isMine = computed(() => summary.value !== undefined && canPropose(summary.value.access))
const { tree } = useTreeData(() => treeId)
const { accept } = useEditing(() => treeId)
const view = computed<'pending' | 'decided'>((previous) => (route.name === 'proposals' ? (route.query.vue === 'tranchees' ? 'decided' : 'pending') : (previous ?? 'pending')))

const list = shallowRef<ProposalList>()
const error = ref('')
let latest = 0
let reading: Promise<void> | undefined
/** Une lecture dépassée par une plus récente attend celle-ci : la liste est à jour quand la réponse arrive. */
const read = (): Promise<void> => (reading = load(++latest))
async function load(request: number) {
  error.value = ''
  try {
    const found = await api.readProposals(treeId, view.value)
    if (request !== latest) return await reading
    list.value = found
  } catch (cause) {
    if (request === latest) error.value = messageOf(cause)
  }
}
watch(view, () => (list.value = undefined))
watch([mayRead, view, () => summary.value?.version, () => summary.value?.proposals], () => (mayRead.value ? read() : undefined), { immediate: true })
// Claude ou un proche travaille pendant que cette page reste ouverte dans un autre onglet.
function onFocus() {
  if (!mayRead.value) return
  void refresh()
  void read()
}

const all = computed(() => list.value?.sessions.flatMap(({ proposals }) => proposals) ?? [])

const current = ref<number>()
const cards = new Map<number, HTMLElement>()
const keep = (id: number, card: unknown) => {
  const element = (card as { $el?: HTMLElement } | null)?.$el
  if (element) cards.set(id, element)
  else cards.delete(id)
}
function choose(id: number | undefined) {
  current.value = id
  void nextTick(() => {
    const card = id === undefined ? undefined : cards.get(id)
    card?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest' })
  })
}
// Une par une. L'ordre ne bouge pas en route : ce qui part laisse sa place, ce qui arrive se met à la fin.
const isReviewing = computed(() => view.value === 'pending' && !isMine.value)
const order = shallowRef<number[]>([])
/** Toutes celles vues ici : le compte ne recule pas quand l'une est tranchée. */
const seen = shallowRef<ReadonlySet<number>>(new Set())
const passed = shallowRef<ReadonlySet<number>>(new Set())
const isListOpen = ref(false)
watch(view, () => {
  order.value = []
  seen.value = passed.value = new Set()
  current.value = undefined
})
watch(all, (found) => {
  if (!list.value || !isReviewing.value) return
  const ids = new Set(found.map(({ id }) => id))
  const gone = new Set(order.value.filter((id) => !ids.has(id)))
  const known = new Set(order.value)
  if (current.value === undefined || !ids.has(current.value)) current.value = nextToReview(order.value, current.value, gone)
  order.value = [...order.value.filter((id) => ids.has(id)), ...reviewOrder(found.filter(({ id }) => !known.has(id)))]
  current.value ??= order.value[0]
  seen.value = new Set([...seen.value, ...ids])
}, { flush: 'sync' })
const rank = computed(() => order.value.indexOf(current.value ?? 0))
const shown = computed(() => (isReviewing.value ? all.value.find(({ id }) => id === current.value) : undefined))
const position = computed(() => seen.value.size - all.value.length + rank.value + 1)
const originOf = ({ sessionId }: ProposalView) => {
  const session = list.value?.sessions.find(({ id }) => id === sessionId)
  return session && headingOf(session)
}
const full = useTemplateRef('full')
/** Le clavier et la lecture à voix haute suivent la proposition affichée. */
const focusShown = () => void nextTick(() => (full.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true }))
function open(id: number | undefined) {
  if (id !== undefined) current.value = id
  focusShown()
}
/** La laisse pour plus tard, avec ce qui s'appuie dessus. */
function pass(one: ProposalView) {
  passed.value = new Set([...passed.value, one.id])
  const left = new Set(lineageOf(all.value, one.id).map(({ id }) => id))
  open(nextToReview(order.value, one.id, left) ?? nextToReview(order.value, one.id, new Set([one.id])))
}
const back = () => rank.value > 0 && open(order.value[rank.value - 1])

/** Ce qui vient d'être tranché quitte la liste tout de suite, même si la relecture tarde ou échoue. */
function leave(decided: readonly number[]) {
  if (!list.value || decided.length === 0) return
  const sessions = list.value.sessions.map((one) => ({ ...one, proposals: one.proposals.filter(({ id }) => !decided.includes(id)) }))
  list.value = { ...list.value, sessions: sessions.filter(({ proposals }) => proposals.length > 0) }
}
/** Une fenêtre qui se ferme rend le clavier à la proposition choisie. Après une décision, la suivante prend sa place : on enchaîne sans la souris. */
async function follow(rank: number, decided: readonly number[] = []) {
  leave(decided)
  if (isReviewing.value) focusShown()
  await read()
  if (!isReviewing.value) choose(all.value[Math.min(rank, all.value.length - 1)]?.id)
}

const busy = ref<number>()
const correcting = shallowRef<ProposalView>()
const rewriting = shallowRef<ContributionTarget>()
const refusing = shallowRef<ProposalView>()
let refusedRank = 0
const validating = shallowRef<ProposalSession>()
const isWorking = ref(false)
const isOpen = computed(() => isListOpen.value || correcting.value !== undefined || refusing.value !== undefined || validating.value !== undefined)

const fail = (cause: unknown) => toast.add(errorNotice(cause))
const rankOf = ({ id }: ProposalView) => all.value.findIndex((one) => one.id === id)

async function validate(one: ProposalView) {
  if (busy.value !== undefined || !isReady(one)) return
  const rank = rankOf(one)
  busy.value = one.id
  try {
    const decided = [...one.needs, one]
    await accept(decided)
    await follow(Math.max(0, rank - one.needs.length), decided.map(({ id }) => id))
  } catch (cause) {
    fail(cause)
    await read()
  } finally {
    busy.value = undefined
  }
}
function askRefusal(one: ProposalView) {
  refusedRank = rankOf(one)
  refusing.value = one
}
function correct(view: ProposalView) {
  if (isMine.value) rewriting.value = { kind: 'again', view }
  else correcting.value = view
}
async function reopen({ id }: ProposalView) {
  busy.value = id
  try {
    put(await api.reopenProposal(treeId, id))
    toast.add({ title: 'Proposition remise à valider', icon: 'i-lucide-undo-2' })
  } catch (cause) {
    fail(cause)
  } finally {
    await read()
    busy.value = undefined
  }
}

/** Ce qu'une séance peut faire entrer d'un coup, avec ce dont elle dépend dans les autres. */
const readyIn = ({ proposals }: ProposalSession) => readyAmong(proposals)
async function validateAll(session: ProposalSession) {
  if (isWorking.value) return
  isWorking.value = true
  try {
    const decided = readyIn(session)
    await accept(decided)
    leave(decided.map(({ id }) => id))
  } catch (cause) {
    fail(cause)
  } finally {
    validating.value = undefined
    await read()
    isWorking.value = false
  }
}

function pick(id: number) {
  isListOpen.value = false
  open(id)
}
function validateFrom(session: ProposalSession) {
  isListOpen.value = false
  validating.value = session
}

const headingOf = ({ from, title, email, createdAt }: ProposalSession) =>
  (from === 'claude' ? title : isMine.value ? `Depuis le ${formatDate(createdAt)}` : `Propositions de ${email ?? 'quelqu’un que tu as invité'}`)

function onKey(event: KeyboardEvent) {
  const from = event.target as HTMLElement | null
  const one = shown.value
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isOpen.value || busy.value !== undefined || !one) return
  if (from?.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="listbox"], [role="menu"]')) return
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (key === 'ArrowRight') pass(one)
  else if (key === 'ArrowLeft') back()
  else if (key === 'v') void validate(one)
  else if (key === 'c' && one.isCorrectable) correct(one)
  else if (key === 'r') askRefusal(one)
  else return
  event.preventDefault()
}
onMounted(() => {
  window.addEventListener('focus', onFocus)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', onFocus)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div class="contents">
    <MissingTree v-if="!summary" />
    <UContainer v-else-if="shown && tree" as="main" class="flex min-h-0 flex-1 flex-col gap-3 pt-3">
      <div class="flex shrink-0 items-center gap-x-3 gap-y-2">
        <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour à l’arbre" :to="{ name: 'tree', params: { treeId } }" />
        <h1 class="font-semibold text-highlighted max-sm:sr-only">Propositions</h1>
        <p class="shrink-0 text-sm text-default tabular-nums" role="status">{{ position }} sur {{ seen.size }}</p>
        <UProgress :model-value="position" :max="seen.size" size="sm" class="max-w-60 min-w-0 flex-1" aria-hidden="true" />
        <div class="ml-auto flex shrink-0 gap-2">
          <UButton color="neutral" variant="ghost" icon="i-lucide-list" aria-label="Voir la liste" @click="isListOpen = true"><span class="max-sm:hidden">Voir la liste</span></UButton>
          <UButton color="neutral" variant="ghost" icon="i-lucide-archive" aria-label="Déjà tranchées" :to="{ name: 'proposals', params: { treeId }, query: { vue: 'tranchees' } }"><span class="max-sm:hidden">Déjà tranchées</span></UButton>
        </div>
      </div>
      <UAlert v-if="error" class="shrink-0" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void read() }]" />
      <ProposalCard
        ref="full" is-full :tree="tree" :view="shown" :is-busy="busy !== undefined" :origin="originOf(shown)"
        @accept="validate(shown)" @correct="correct(shown)" @refuse="askRefusal(shown)" @attached="read"
      >
        <template #pass>
          <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-chevron-left" aria-label="Revenir à la précédente" class="max-sm:hidden" :disabled="rank <= 0 || busy !== undefined" @click="back" />
          <UButton color="neutral" variant="ghost" size="lg" trailing-icon="i-lucide-chevron-right" class="justify-center max-sm:flex-1" :disabled="all.length < 2 || busy !== undefined" @click="pass(shown)">Passer</UButton>
        </template>
      </ProposalCard>
      <ProposalQueue v-model:open="isListOpen" :sessions="list?.sessions ?? []" :current="current" :passed="passed" :heading-of="headingOf" @pick="pick" @all="validateFrom" />
    </UContainer>
    <main v-else class="min-h-0 flex-1 overflow-y-auto">
      <UContainer class="max-w-5xl space-y-8 py-8 sm:py-10">
        <div>
          <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'tree', params: { treeId } }">Retour à l’arbre</UButton>
          <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted sm:text-3xl">{{ isMine ? 'Tes propositions' : 'Propositions' }}</h1>
          <p class="mt-1 max-w-prose text-muted">{{ isMine ? 'Elles entrent dans l’arbre quand son propriétaire, ou une personne qui peut le modifier, les a validées.' : 'Ce que Claude et tes proches proposent. Rien n’entre dans l’arbre sans ton accord. Une proposition validée figure dans l’historique, et s’annule. Une piste pour une énigme rejoint son dossier.' }}</p>
        </div>
        <p v-if="!mayRead" class="text-default">Seules les personnes qui peuvent modifier les fiches, ou proposer, voient les propositions.</p>
        <template v-else>
          <nav aria-label="Propositions" class="flex flex-wrap gap-2">
            <UButton :variant="view === 'pending' ? 'solid' : 'subtle'" color="neutral" :aria-current="view === 'pending' ? 'page' : undefined" :to="{ name: 'proposals', params: { treeId } }">{{ isMine ? 'En attente' : 'À valider' }}<template v-if="summary.proposals > 0"> ({{ summary.proposals }})</template></UButton>
            <UButton :variant="view === 'decided' ? 'solid' : 'subtle'" color="neutral" :aria-current="view === 'decided' ? 'page' : undefined" :to="{ name: 'proposals', params: { treeId }, query: { vue: 'tranchees' } }">Déjà tranchées</UButton>
          </nav>
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void read() }]" />
          <template v-else-if="list && list.sessions.length === 0">
            <p v-if="view === 'decided'" class="text-default">Aucune proposition tranchée pour l’instant.</p>
            <div v-else-if="isMine" class="space-y-4 rounded-xl bg-default p-8 text-center ring ring-default">
              <p class="text-lg font-semibold text-highlighted">Aucune proposition en attente</p>
              <p class="mx-auto max-w-prose text-muted">Ouvre la fiche d’une personne pour proposer un proche, un événement, une correction ou une note.</p>
              <UButton color="neutral" variant="subtle" icon="i-lucide-users-round" :to="{ name: 'people', params: { treeId } }">Voir les personnes</UButton>
            </div>
            <div v-else class="space-y-4 rounded-xl bg-default p-8 text-center ring ring-default">
              <p class="text-lg font-semibold text-highlighted">Rien à valider</p>
              <p v-if="seen.size > 0" class="mx-auto max-w-prose text-default">C’est fini : tout est tranché. Tu retrouves tes décisions dans « Déjà tranchées ».</p>
              <p v-else class="mx-auto max-w-prose text-muted">Dans Claude Code, demande par exemple : « Cherche les parents de cette personne et propose-les dans l’arbre. »</p>
              <UButton v-if="isOwner(summary.access)" color="neutral" variant="subtle" icon="i-lucide-plug" :to="{ name: 'claude', query: { arbre: treeId } }">Connecter Claude</UButton>
            </div>
          </template>

          <template v-if="list && tree && !isReviewing">
            <section v-for="session in list.sessions" :key="session.id" class="space-y-4" :aria-label="headingOf(session)">
              <div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div class="min-w-0 flex-1 basis-80 space-y-1">
                  <h2 class="text-xl font-semibold break-words text-highlighted">{{ headingOf(session) }}</h2>
                  <p v-if="session.from === 'claude'" class="text-sm text-muted">Séance de Claude du {{ formatDate(session.createdAt) }}, connexion « {{ session.linkName }} »</p>
                  <p v-else-if="!isMine" class="text-sm text-muted">Depuis le {{ formatDate(session.createdAt) }}</p>
                  <NoteText v-if="session.summary" :text="session.summary" class="pt-1" />
                </div>
              </div>
              <div class="divide-y divide-default rounded-xl bg-default ring ring-default">
                <ProposalCard
                  v-for="one in session.proposals" :key="one.id" :ref="(card) => keep(one.id, card)" :tree="tree" :view="one" :is-busy="busy === one.id" :is-mine="isMine"
                  @focusin="current = one.id" @correct="correct(one)" @refuse="askRefusal(one)" @reopen="reopen(one)"
                />
              </div>
            </section>
            <p v-if="list.hasMore" class="text-sm text-muted">Seules les 100 dernières sont montrées.</p>
          </template>
        </template>
      </UContainer>
    </main>
    <template v-if="summary && isMine">
      <ContributionEditor v-if="tree" v-model:target="rewriting" :tree="tree" @done="follow(Math.max(0, all.findIndex(({ id }) => id === current)))" @closed="choose(current)" />
      <WithdrawModal v-model:target="refusing" :tree-id="treeId" :all="all" @done="follow(refusedRank, $event)" @closed="choose(current)" />
    </template>
    <template v-else-if="summary">
      <ProposalEditor v-if="tree" v-model:target="correcting" :tree="tree" @done="follow(0, $event)" @closed="focusShown" />
      <RefusalModal v-model:target="refusing" :tree-id="treeId" :all="all" @done="follow(0, $event)" @failed="read" @closed="focusShown" />
      <UModal :open="validating !== undefined" :title="`Valider ${validating ? readyIn(validating).length : 0} propositions ?`" :description="validating && headingOf(validating)" @update:open="!$event && (validating = undefined)" @after:leave="focusShown">
        <template #body><p class="text-default">Elles entrent toutes dans l’arbre, ou aucune si deux se contredisent. Celles qui sont périmées ou bloquées restent en attente.</p></template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" @click="validating = undefined">Annuler</UButton>
            <UButton icon="i-lucide-check-check" :loading="isWorking" @click="validating && validateAll(validating)">Tout valider</UButton>
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
