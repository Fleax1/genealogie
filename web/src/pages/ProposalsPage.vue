<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { REFUSAL_MAX, type ProposalList, type ProposalSession, type ProposalView } from '../../../core/proposals.ts'
import { canModify, isOwner } from '../../../core/sharing.ts'
import { api } from '../api.ts'
import MissingTree from '../components/MissingTree.vue'
import NoteText from '../components/NoteText.vue'
import ProposalCard from '../components/ProposalCard.vue'
import ProposalEditor from '../components/ProposalEditor.vue'
import { useEditing } from '../editing.ts'
import { useTreeData } from '../tree-data.ts'
import { formatDate, messageOf, plural, useTrees } from '../trees.ts'

/** Ce que Claude propose pour un arbre. Rien n'y entre sans une décision prise ici. */
const { trees, put, refresh } = useTrees()
const toast = useToast()
const route = useRoute()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const mayDecide = computed(() => summary.value !== undefined && canModify(summary.value.access))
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
watch([mayDecide, view, () => summary.value?.version, () => summary.value?.proposals], () => (mayDecide.value ? read() : undefined), { immediate: true })
// Claude travaille pendant que cette page reste ouverte dans un autre onglet.
function onFocus() {
  if (!mayDecide.value) return
  void refresh()
  void read()
}

const all = computed(() => list.value?.sessions.flatMap(({ proposals }) => proposals) ?? [])
const isReady = ({ isStale, problem }: ProposalView) => !isStale && problem === ''

// Au clavier : une proposition est choisie, les flèches passent à la suivante.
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
/** Une fenêtre qui se ferme rend le clavier à la proposition choisie. Après une décision, la suivante prend sa place : on enchaîne sans la souris. */
async function follow(rank: number) {
  await read()
  choose(all.value[Math.min(rank, all.value.length - 1)]?.id)
}

const busy = ref<number>()
const correcting = shallowRef<ProposalView>()
const refusing = shallowRef<ProposalView>()
const reason = ref('')
const validating = shallowRef<ProposalSession>()
const isWorking = ref(false)
const isOpen = computed(() => correcting.value !== undefined || refusing.value !== undefined || validating.value !== undefined)

const fail = (cause: unknown) => toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
const rankOf = ({ id }: ProposalView) => all.value.findIndex((one) => one.id === id)

async function validate(one: ProposalView) {
  if (busy.value !== undefined || !isReady(one)) return
  const rank = rankOf(one)
  busy.value = one.id
  try {
    await accept([...one.needs, one])
    await follow(Math.max(0, rank - one.needs.length))
  } catch (cause) {
    fail(cause)
    await read()
  } finally {
    busy.value = undefined
  }
}
function askRefusal(one: ProposalView) {
  reason.value = ''
  refusing.value = one
}
async function refuse(one: ProposalView) {
  if (isWorking.value) return
  isWorking.value = true
  try {
    const rank = rankOf(one)
    put(await api.refuseProposals(treeId, [one.id], reason.value))
    refusing.value = undefined
    toast.add({ title: 'Proposition refusée', icon: 'i-lucide-x' })
    await follow(rank)
  } catch (cause) {
    fail(cause)
    await read()
  } finally {
    isWorking.value = false
  }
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
function readyIn({ proposals }: ProposalSession) {
  const found = new Map<number, { id: number; revision: string }>()
  for (const one of proposals.filter(isReady)) for (const each of [...one.needs, one]) found.set(each.id, each)
  return [...found.values()]
}
async function validateAll(session: ProposalSession) {
  if (isWorking.value) return
  isWorking.value = true
  try {
    await accept(readyIn(session))
  } catch (cause) {
    fail(cause)
  } finally {
    validating.value = undefined
    await read()
    isWorking.value = false
  }
}

function onKey(event: KeyboardEvent) {
  const from = event.target as HTMLElement | null
  if (event.ctrlKey || event.metaKey || event.altKey || isOpen.value || view.value !== 'pending' || all.value.length === 0) return
  if (from?.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="listbox"], [role="menu"], [aria-label="Image agrandie"]')) return
  const rank = all.value.findIndex(({ id }) => id === current.value)
  const one = all.value[rank]
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (key === 'ArrowDown') choose(all.value[Math.min(rank + 1, all.value.length - 1)]!.id)
  else if (key === 'ArrowUp') choose(all.value[Math.max(rank - 1, 0)]!.id)
  else if (!one || event.repeat) return
  else if (key === 'v') void validate(one)
  else if (key === 'c' && one.isCorrectable) correcting.value = one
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
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="max-w-5xl flex-1 space-y-8 py-8 sm:py-10">
    <div>
      <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'tree', params: { treeId } }">Retour à l’arbre</UButton>
      <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted sm:text-3xl">Propositions de Claude</h1>
      <p class="mt-1 max-w-prose text-muted">Rien n’entre dans l’arbre sans ton accord. Une proposition validée figure dans l’historique, et s’annule.</p>
    </div>
    <p v-if="!mayDecide" class="text-default">Seules les personnes qui peuvent modifier les fiches voient les propositions.</p>
    <template v-else>
      <nav aria-label="Propositions" class="flex flex-wrap gap-2">
        <UButton :variant="view === 'pending' ? 'solid' : 'subtle'" color="neutral" :aria-current="view === 'pending' ? 'page' : undefined" :to="{ name: 'proposals', params: { treeId } }">À valider<template v-if="summary.proposals > 0"> ({{ summary.proposals }})</template></UButton>
        <UButton :variant="view === 'decided' ? 'solid' : 'subtle'" color="neutral" :aria-current="view === 'decided' ? 'page' : undefined" :to="{ name: 'proposals', params: { treeId }, query: { vue: 'tranchees' } }">Déjà tranchées</UButton>
      </nav>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void read() }]" />
      <template v-else-if="list && list.sessions.length === 0">
        <p v-if="view === 'decided'" class="text-default">Aucune proposition tranchée pour l’instant.</p>
        <div v-else class="space-y-4 rounded-xl p-8 text-center ring ring-default">
          <p class="text-lg font-semibold text-highlighted">Rien à valider</p>
          <p class="mx-auto max-w-prose text-muted">Dans Claude Code, demande par exemple : « Cherche les parents de cette personne et propose-les dans l’arbre. »</p>
          <UButton v-if="isOwner(summary.access)" color="neutral" variant="subtle" icon="i-lucide-plug" :to="{ name: 'claude', query: { arbre: treeId } }">Connecter Claude</UButton>
        </div>
      </template>

      <template v-if="list && tree">
        <p v-if="view === 'pending' && all.length > 0" class="text-sm text-muted pointer-coarse:hidden">
          Au clavier : <UKbd>↓</UKbd> <UKbd>↑</UKbd> pour choisir, <UKbd>V</UKbd> valider, <UKbd>C</UKbd> corriger, <UKbd>R</UKbd> refuser.
        </p>
        <section v-for="session in list.sessions" :key="session.id" class="space-y-4" :aria-label="session.title">
          <div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div class="min-w-0 flex-1 basis-80 space-y-1">
              <h2 class="text-xl font-semibold break-words text-highlighted">{{ session.title }}</h2>
              <p class="text-sm text-muted">Séance du {{ formatDate(session.createdAt) }}, connexion « {{ session.linkName }} »</p>
              <NoteText v-if="session.summary" :text="session.summary" class="pt-1" />
            </div>
            <UButton v-if="view === 'pending' && readyIn(session).length > 1" color="neutral" variant="subtle" icon="i-lucide-check-check" @click="validating = session">Valider les {{ readyIn(session).length }}</UButton>
          </div>
          <div class="divide-y divide-default rounded-xl ring ring-default">
            <ProposalCard
              v-for="one in session.proposals" :key="one.id" :ref="(card) => keep(one.id, card)" :tree="tree" :view="one" :is-busy="busy === one.id"
              :class="current === one.id && view === 'pending' && 'bg-primary/5 ring-2 ring-inset ring-primary/50 first:rounded-t-xl last:rounded-b-xl'"
              @focusin="current = one.id" @accept="validate(one)" @correct="correcting = one" @refuse="askRefusal(one)" @reopen="reopen(one)"
            />
          </div>
        </section>
        <p v-if="list.hasMore" class="text-sm text-muted">Seules les 100 dernières sont montrées.</p>
      </template>

      <ProposalEditor v-if="tree" v-model:target="correcting" :tree="tree" @done="follow(Math.max(0, all.findIndex(({ id }) => id === current)))" @closed="choose(current)" />
      <UModal :open="refusing !== undefined" title="Refuser cette proposition ?" :description="refusing?.title" @update:open="!$event && (refusing = undefined)" @after:leave="choose(current)">
        <template #body>
          <form id="refusal-form" class="space-y-4" @submit.prevent="refusing && refuse(refusing)">
            <UFormField label="Motif" hint="Facultatif" help="Claude le relira, pour ne pas la proposer de nouveau.">
              <UTextarea v-model="reason" size="lg" class="w-full" :rows="3" autoresize :maxlength="REFUSAL_MAX" autofocus @keydown.enter.ctrl.prevent="refusing && refuse(refusing)" @keydown.enter.meta.prevent="refusing && refuse(refusing)" />
            </UFormField>
            <p v-if="refusing && refusing.neededBy > 0" class="text-sm text-default">{{ plural(refusing.neededBy, 'autre proposition s’appuie', 'autres propositions s’appuient') }} dessus : {{ refusing.neededBy === 1 ? 'elle restera' : 'elles resteront' }} en attente, sans pouvoir être {{ refusing.neededBy === 1 ? 'validée' : 'validées' }}.</p>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" @click="refusing = undefined">Annuler</UButton>
            <UButton type="submit" form="refusal-form" :loading="isWorking">Refuser</UButton>
          </div>
        </template>
      </UModal>
      <UModal :open="validating !== undefined" :title="`Valider ${validating ? readyIn(validating).length : 0} propositions ?`" :description="validating?.title" @update:open="!$event && (validating = undefined)" @after:leave="choose(current)">
        <template #body><p class="text-default">Elles entrent toutes dans l’arbre, ou aucune si deux se contredisent. Celles qui sont périmées ou bloquées restent en attente.</p></template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" @click="validating = undefined">Annuler</UButton>
            <UButton icon="i-lucide-check-check" :loading="isWorking" @click="validating && validateAll(validating)">Tout valider</UButton>
          </div>
        </template>
      </UModal>
    </template>
  </UContainer>
</template>
