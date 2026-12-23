<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/tree/ancestors.ts'
import { APP_NAME } from '../../../core/app.ts'
import { hasChildren } from '../../../core/tree/compact.ts'
import { FAMILY_CARD, layoutFamily, type FamilyNode } from '../../../core/views/family-view.ts'
import { displayName, ofPerson } from '../../../core/text/names.ts'
import { relativeTitle, type RelativeTarget } from '../../../core/edit/relative-choices.ts'
import { canModify, canPropose } from '../../../core/sharing/sharing.ts'
import { boundsOf, type Box } from '../../../core/views/tree-drawing.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { useBranchColors } from '../ui/branch-colors.ts'
import AddRelativeMenu from '../components/editor/AddRelativeMenu.vue'
import DraftDialog from '../components/proposals/DraftDialog.vue'
import FamilyCard from '../components/drawing/FamilyCard.vue'
import MissingTree from '../components/research/MissingTree.vue'
import LinkPrompt from '../components/drawing/LinkPrompt.vue'
import PersonPanel from '../components/person/PersonPanel.vue'
import PersonPicker from '../components/editor/PersonPicker.vue'
import RelativeEditor from '../components/editor/RelativeEditor.vue'
import StepperField from '../components/drawing/StepperField.vue'
import TreeCanvas from '../components/drawing/TreeCanvas.vue'
import TreePlus from '../components/drawing/TreePlus.vue'
import TreeTools from '../components/drawing/TreeTools.vue'
import { useDrawnTree } from '../data/drafts.ts'
import { rootOf } from '../data/root.ts'
import { isPhone } from '../ui/screen.ts'
import { isRecord, stored } from '../data/stored.ts'
import { useLinkPick } from '../ui/link-pick.ts'
import { useMissing } from '../data/missing.ts'
import { plural, summaryOf } from '../data/trees.ts'

const MAX_UP = 5
const MAX_DOWN = 4
interface Settings { up: number; down: number; hasCollaterals: boolean }
const isLevel = (value: unknown, max: number) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= max
const settings = stored<Settings>('vue-famille', { up: 2, down: 1, hasCollaterals: true }, (value): value is Settings =>
  isRecord(value) && isLevel(value.up, MAX_UP) && isLevel(value.down, MAX_DOWN) && typeof value.hasCollaterals === 'boolean')
/** Oncles, tantes et au-dessus : repliés au départ sur téléphone, où ils pousseraient les ascendants hors de l'écran. */
const hasUncles = stored<boolean>('vue-famille.oncles', !isPhone.value, (value) => typeof value === 'boolean')
/** Fratries dépliées une à une. */
const unfolded = ref(new Set<number>())

const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, official, error, reload, count, draft, waiting } = useDrawnTree(() => treeId)
const { ancestors, isKept } = useAncestorFilter(() => treeId, tree)
const { colorOf } = useBranchColors()
const { gapLabels, isSpotlit } = useMissing(() => treeId)

/** Garde le dernier dessin pendant que la page change. */
const centerId = computed<number | undefined>((previous) =>
  route.name === 'family' ? Number(route.params.personId) || summary.value?.root?.id : previous)
const center = computed(() => tree.value?.personOf.get(centerId.value ?? 0))
const layout = computed(() =>
  tree.value && center.value ? layoutFamily(tree.value, center.value.id, { ...settings.value, isKept: isKept.value, isFolded: (id) => !hasUncles.value && !unfolded.value.has(id) }) : undefined)

const boxOf = ({ x, y }: FamilyNode): Box => ({ x: x - FAMILY_CARD.width / 2, y, ...FAMILY_CARD })
const cards = computed(() => (layout.value?.nodes ?? []).map((node) => ({ ...boxOf(node), color: colorOf(node.branch), isMain: node.isCenter })))
const focus = computed(() => boxOf(layout.value!.nodes.find(({ isCenter }) => isCenter)!))
const name = computed(() => {
  const { up, down, hasCollaterals } = settings.value
  return ['famille', treeId, tree.value?.importedAt, centerId.value, up, down, hasCollaterals, hasUncles.value, isKept.value ? tree.value?.people.filter(({ id }) => isKept.value!(id)).length : ''].join('.')
})

/** Personne dont on lit les propositions. */
const reviewing = ref<number>()
const chosen = ref<string>()
const chosenNode = computed(() => layout.value?.nodes.find(({ key }) => key === chosen.value))
const chosenPerson = computed(() => tree.value?.personOf.get(chosenNode.value?.id ?? 0))
watch(centerId, () => {
  chosen.value = undefined
  unfolded.value = new Set()
})
const mayModify = computed(() => summary.value !== undefined && canModify(summary.value.access))
const mayPropose = computed(() => summary.value !== undefined && canPropose(summary.value.access))
/** Proche à ajouter, depuis une place inconnue ou depuis la personne choisie. */
const adding = ref<RelativeTarget | 'first'>()
const addLabel = ({ missing }: FamilyNode) =>
  ((mayModify.value || mayPropose.value) && linkFrom.value === undefined && missing && tree.value ? relativeTitle(tree.value, missing).replace(/^Ajouter/, mayPropose.value ? 'Proposer' : 'Ajouter') : undefined)
const { first: linkFrom, take } = useLinkPick(treeId)
const canvas = useTemplateRef('canvas')
const open = (id: number) => router.push({ name: 'family', params: { treeId, personId: id } })

/** Déplie une fratrie, et amène à l'écran ceux qui apparaissent. */
async function unfold(id: number) {
  const known = new Set(layout.value?.nodes.map(({ key }) => key))
  unfolded.value = new Set([...unfolded.value, id])
  await nextTick()
  const corners = (layout.value?.nodes ?? []).filter((node) => node.id === id || !known.has(node.key)).map(boxOf)
  canvas.value?.frameOn(boundsOf(corners, FAMILY_CARD))
}

/** Revient à l'individu racine. S'il est déjà au centre, l'arbre se replace seulement à l'écran. */
function showRoot(id: number) {
  if (id === centerId.value) canvas.value?.center()
  else void open(id)
}

watchEffect(() => {
  if (route.name === 'family' && center.value) document.title = `Famille de ${displayName(center.value)} · ${APP_NAME}`
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <main v-else class="relative min-h-0 flex-1">
    <h1 class="sr-only">Vue famille{{ center ? ` de ${displayName(center)}` : '' }}</h1>
    <UContainer v-if="error && !tree" class="py-8">
      <UAlert color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    </UContainer>
    <template v-else-if="tree && layout">
      <TreeCanvas ref="canvas" :name="name" :label="`Famille de ${displayName(center)}`" :bounds="layout.bounds" :lines="layout.lines" :cards="cards" :focus="focus" :is-covered="chosenPerson !== undefined || linkFrom !== undefined" @clear="linkFrom = chosen = undefined">
        <template #default="{ isNear }">
          <circle v-for="(dot, index) in layout.dots" :key="`union.${index}`" :cx="dot.x" :cy="dot.y" r="4" class="fill-(--ui-bg) stroke-(--tree-line)" stroke-width="1.75" />
          <template v-for="node in layout.nodes" :key="node.key">
            <g v-if="isNear(boxOf(node))" class="tree-place" :style="{ transform: `translate(${node.x - FAMILY_CARD.width / 2}px, ${node.y}px)` }">
              <FamilyCard :node="node" :person="node.id === undefined ? undefined : tree.personOf.get(node.id)" :color="colorOf(node.branch)" :gaps="node.id === undefined ? [] : gapLabels(node.id)" :is-spotlit="isSpotlit" :waiting="waiting(node.id)" :is-selected="node.id !== undefined && node.id === chosenNode?.id" :add-label="addLabel(node)" @add="adding = node.missing" @choose="take(node.id) || (chosen = node.key)" />
            </g>
          </template>
          <TreePlus v-for="{ id, count: size, x, y } in layout.folds" :key="`fold.${id}`" :count="size" :x="x" :y="y" :label="`Montrer ${plural(size, 'frère ou sœur', 'frères et sœurs')} ${ofPerson(displayName(tree.personOf.get(id)))}`" @open="unfold(id)" />
        </template>
        <template #tools="{ canvas: tools }">
          <TreeTools :canvas="tools" :count="count" :root="rootOf(tree, summary)" has-branches @root="showRoot(summary.root!.id)">
            <StepperField v-model="settings.up" label="Générations au-dessus" :max="MAX_UP" />
            <StepperField v-model="settings.down" label="Générations en dessous" :max="MAX_DOWN" />
            <USwitch v-model="settings.hasCollaterals" class="flex-row-reverse justify-between" :ui="{ wrapper: 'ms-0' }" label="Frères et sœurs, oncles et tantes" />
            <USwitch v-if="settings.hasCollaterals" v-model="hasUncles" class="flex-row-reverse justify-between" :ui="{ wrapper: 'ms-0' }" label="Déplier les oncles et tantes" description="Sinon, un « +2 » les ouvre" />
          </TreeTools>
        </template>
      </TreeCanvas>
      <LinkPrompt v-if="linkFrom !== undefined" :tree-id="treeId" :person-id="linkFrom" :name="displayName(tree.personOf.get(linkFrom))" @cancel="linkFrom = undefined" />
      <PersonPanel
        v-else-if="chosenPerson && chosenNode" :tree-id="treeId" :person="chosenPerson" :relation="chosenNode.relation" :color="colorOf(chosenNode.branch)"
        :sosa="formatSosa(ancestors?.numbers.get(chosenPerson.id))" :gaps="gapLabels(chosenPerson.id)" can-link :has-descent="hasChildren(tree, chosenPerson.id)" :waiting="waiting(chosenPerson.id)" @proposals="reviewing = chosenPerson.id" @close="chosen = undefined" @link="linkFrom = chosenPerson.id"
      >
        <template v-if="!chosenNode.isCenter && !chosenNode.isDraft" #action>
          <UButton class="flex-1 justify-center" size="lg" color="neutral" variant="subtle" icon="i-lucide-locate-fixed" @click="open(chosenPerson.id)">Centrer</UButton>
        </template>
        <template v-if="mayPropose || (mayModify && !chosenNode.isDraft)" #add><AddRelativeMenu :person-id="chosenPerson.id" block :is-proposal="mayPropose" @pick="adding = $event" /></template>
      </PersonPanel>
      <RelativeEditor v-if="mayModify && official" v-model:target="adding" :tree-id="treeId" :tree="official" />
      <RelativeEditor v-else-if="mayPropose" v-model:target="adding" :tree-id="treeId" :tree="tree" is-proposal />
      <DraftDialog v-if="official && count > 0" v-model:person-id="reviewing" :tree="official" :drawn="tree" :draft="draft" />
    </template>
    <UContainer v-else-if="tree && centerId !== undefined" class="py-12 text-center">
      <h2 class="text-2xl font-semibold text-highlighted">Cette personne n’est pas dans l’arbre</h2>
      <p class="mt-2 text-muted">Sa fiche a pu être supprimée, ou disparaître avec un nouvel import.</p>
    </UContainer>
    <UContainer v-else-if="tree" class="max-w-xl py-10">
      <h2 class="text-xl font-semibold text-highlighted">De qui veux-tu voir la famille ?</h2>
      <p class="mt-1 mb-4 text-muted">Tu pourras passer d’une personne à l’autre depuis l’arbre.</p>
      <PersonPicker :tree-id="treeId" @choose="open($event.id)" />
    </UContainer>
    <p v-else class="appear-late py-12 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>
  </main>
</template>
