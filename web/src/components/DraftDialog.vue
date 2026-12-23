<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, shallowRef, watch } from 'vue'
import { proposalsAbout, type DraftTree } from '../../../core/drafts.ts'
import { displayName } from '../../../core/names.ts'
import { canPropose } from '../../../core/sharing.ts'
import { isReady, lineageOf, readyAmong, type ProposalView } from '../../../core/proposals.ts'
import { api } from '../api.ts'
import { useEditing, type ContributionTarget } from '../editing.ts'
import type { LoadedTree } from '../tree-data.ts'
import { messageOf, useTrees } from '../trees.ts'
import ContributionEditor from './ContributionEditor.vue'
import ProposalCard from './ProposalCard.vue'
import ProposalEditor from './ProposalEditor.vue'
import RefusalModal from './RefusalModal.vue'
import WithdrawModal from './WithdrawModal.vue'

/** Ce qui est proposé sur une personne, à trancher sans quitter l'arbre ni la fiche. `tree` : l'arbre officiel. `drawn` : avec ses brouillons. */
const props = defineProps<{ tree: LoadedTree; drawn: LoadedTree; draft: DraftTree | undefined }>()
const personId = defineModel<number | undefined>('personId', { required: true })
const { accept } = useEditing(() => props.tree.treeId)
const toast = useToast()
const { trees } = useTrees()
/** Un proche ne lit ici que ce qu'il a proposé : il le reprend ou le retire. */
const isMine = computed(() => trees.value.some(({ id, access }) => id === props.tree.treeId && canPropose(access)))

const all = shallowRef<ProposalView[]>()
const error = ref('')
let latest = 0
async function read() {
  const request = ++latest
  error.value = ''
  try {
    const { sessions } = await api.readProposals(props.tree.treeId, 'pending')
    if (request === latest) all.value = sessions.flatMap(({ proposals }) => proposals)
  } catch (cause) {
    if (request === latest) error.value = messageOf(cause)
  }
}
/** Ce qui vient d'être tranché quitte la fenêtre tout de suite, sans attendre que l'arbre soit relu. */
const leave = (decided: readonly number[]) => (all.value = all.value?.filter(({ id }) => !decided.includes(id)))
/** Gardés pendant que la fenêtre se ferme. */
const name = ref('')
const ids = shallowRef<ReadonlySet<number>>(new Set())
watch([personId, () => props.draft], ([id]) => {
  if (id === undefined || !props.draft) return
  const about = proposalsAbout(props.draft, id)
  // Tout est tranché : rien ne reste à lire ici.
  if (about.length === 0) {
    personId.value = undefined
    return
  }
  name.value = displayName(props.drawn.personOf.get(id))
  ids.value = new Set(about.map((one) => one.id))
  void read()
}, { immediate: true })
const views = computed(() => all.value?.filter(({ id }) => ids.value.has(id)) ?? [])
/** Ce qui entrerait avec toute la lignée, si elle va plus loin que ce que la proposition demande déjà. */
const lineage = (one: ProposalView) => {
  const ready = isReady(one) ? readyAmong(lineageOf(all.value ?? [], one.id)) : []
  return ready.length > one.needs.length + 1 ? ready : undefined
}

const busy = ref<number>()
const correcting = shallowRef<ProposalView>()
const refusing = shallowRef<ProposalView>()
const rewriting = shallowRef<ContributionTarget>()
const correct = (view: ProposalView) => {
  if (isMine.value) rewriting.value = { kind: 'again', view }
  else correcting.value = view
}
async function validate(one: ProposalView, list: readonly { id: number; revision: string }[] = [...one.needs, one]) {
  if (busy.value !== undefined) return
  busy.value = one.id
  try {
    await accept(list)
    leave(list.map(({ id }) => id))
  } catch (cause) {
    toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
    await read()
  } finally {
    busy.value = undefined
  }
}
</script>

<template>
  <UModal :open="personId !== undefined" :title="isMine ? 'Tes propositions' : 'Propositions'" :description="name" :ui="{ content: 'max-w-3xl', body: 'p-0 sm:p-0' }" @update:open="!$event && (personId = undefined)">
    <template #body>
      <UAlert v-if="error" class="m-4" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void read() }]" />
      <p v-else-if="!all" class="appear-late p-6 text-muted" role="status">Chargement…</p>
      <div v-else class="divide-y divide-default">
        <div v-for="one in views" :key="one.id">
          <ProposalCard :tree="tree" :view="one" :is-busy="busy === one.id" :is-mine="isMine" :has-origin="!isMine" @accept="validate(one)" @correct="correct(one)" @refuse="refusing = one" />
          <div v-if="!isMine && lineage(one)" class="px-4 pb-4 sm:px-5 sm:pb-5">
            <UButton color="neutral" variant="subtle" icon="i-lucide-check-check" :disabled="busy !== undefined" @click="validate(one, lineage(one))">Valider toute la lignée ({{ lineage(one)!.length }})</UButton>
          </div>
        </div>
      </div>
      <template v-if="isMine">
        <ContributionEditor v-model:target="rewriting" :tree="drawn" @done="read" />
        <WithdrawModal v-model:target="refusing" :tree-id="tree.treeId" :all="all ?? []" @done="read" />
      </template>
      <template v-else>
        <ProposalEditor v-model:target="correcting" :tree="tree" @done="leave" />
        <RefusalModal v-model:target="refusing" :tree-id="tree.treeId" :all="all ?? []" @done="leave" @failed="read" />
      </template>
    </template>
  </UModal>
</template>
