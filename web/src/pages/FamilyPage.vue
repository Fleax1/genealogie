<script setup lang="ts">
import { computed, ref, useTemplateRef, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { APP_NAME } from '../../../core/app.ts'
import { hasChildren } from '../../../core/compact.ts'
import { FAMILY_CARD, layoutFamily, type FamilyNode } from '../../../core/family-view.ts'
import { displayName } from '../../../core/names.ts'
import { relativeTitle, type RelativeTarget } from '../../../core/relative-choices.ts'
import { canModify, canPropose } from '../../../core/sharing.ts'
import type { Box } from '../../../core/tree-drawing.ts'
import { useAncestorFilter } from '../ancestor-filter.ts'
import { useBranchColors } from '../branch-colors.ts'
import AddRelativeMenu from '../components/AddRelativeMenu.vue'
import BranchLegend from '../components/BranchLegend.vue'
import DraftDialog from '../components/DraftDialog.vue'
import DraftToggle from '../components/DraftToggle.vue'
import FamilyCard from '../components/FamilyCard.vue'
import MissingTree from '../components/MissingTree.vue'
import GapToggle from '../components/GapToggle.vue'
import LinkPrompt from '../components/LinkPrompt.vue'
import PersonPanel from '../components/PersonPanel.vue'
import PersonPicker from '../components/PersonPicker.vue'
import RelativeEditor from '../components/RelativeEditor.vue'
import RootButton from '../components/RootButton.vue'
import StepperField from '../components/StepperField.vue'
import TreeCanvas from '../components/TreeCanvas.vue'
import { useDrawnTree } from '../drafts.ts'
import { isRecord, stored } from '../stored.ts'
import { useLinkPick } from '../link-pick.ts'
import { useMissing } from '../missing.ts'
import { useTrees } from '../trees.ts'

const MAX_UP = 5
const MAX_DOWN = 4
interface Settings { up: number; down: number; hasCollaterals: boolean }
const isLevel = (value: unknown, max: number) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= max
const settings = stored<Settings>('vue-famille', { up: 2, down: 1, hasCollaterals: true }, (value): value is Settings =>
  isRecord(value) && isLevel(value.up, MAX_UP) && isLevel(value.down, MAX_DOWN) && typeof value.hasCollaterals === 'boolean')

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, official, error, reload, count, draft, waiting } = useDrawnTree(() => treeId)
const { ancestors, isKept } = useAncestorFilter(() => treeId, tree)
const { colorOf } = useBranchColors()
const { gapLabels, isSpotlit } = useMissing(() => treeId)

/** Garde le dernier dessin pendant que la page change. */
const centerId = computed<number | undefined>((previous) =>
  route.name === 'family' ? Number(route.params.personId) || summary.value?.root?.id : previous)
const center = computed(() => tree.value?.personOf.get(centerId.value ?? 0))
const layout = computed(() =>
  tree.value && center.value ? layoutFamily(tree.value, center.value.id, { ...settings.value, isKept: isKept.value }) : undefined)

const boxOf = ({ x, y }: FamilyNode): Box => ({ x: x - FAMILY_CARD.width / 2, y, ...FAMILY_CARD })
const cards = computed(() => (layout.value?.nodes ?? []).map((node) => ({ ...boxOf(node), color: colorOf(node.branch), isMain: node.isCenter })))
const focus = computed(() => boxOf(layout.value!.nodes.find(({ isCenter }) => isCenter)!))
const name = computed(() => {
  const { up, down, hasCollaterals } = settings.value
  return ['famille', treeId, tree.value?.importedAt, centerId.value, up, down, hasCollaterals, isKept.value ? layout.value?.nodes.length : ''].join('.')
})

/** Personne dont on lit les propositions. */
const reviewing = ref<number>()
const chosen = ref<string>()
const chosenNode = computed(() => layout.value?.nodes.find(({ key }) => key === chosen.value))
const chosenPerson = computed(() => tree.value?.personOf.get(chosenNode.value?.id ?? 0))
watch(centerId, () => {
  chosen.value = undefined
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
      <TreeCanvas ref="canvas" :name="name" :label="`Famille de ${displayName(center)}`" :bounds="layout.bounds" :lines="layout.lines" :cards="cards" :focus="focus" @clear="linkFrom = chosen = undefined">
        <template #default="{ isNear }">
          <circle v-for="(dot, index) in layout.dots" :key="`union.${index}`" :cx="dot.x" :cy="dot.y" r="4" class="fill-(--ui-bg) stroke-(--tree-line)" stroke-width="1.75" />
          <template v-for="node in layout.nodes" :key="node.key">
            <g v-if="isNear(boxOf(node))" class="tree-place" :style="{ transform: `translate(${node.x - FAMILY_CARD.width / 2}px, ${node.y}px)` }">
              <FamilyCard :node="node" :person="node.id === undefined ? undefined : tree.personOf.get(node.id)" :color="colorOf(node.branch)" :gaps="node.id === undefined ? [] : gapLabels(node.id)" :is-spotlit="isSpotlit" :waiting="waiting(node.id)" :is-selected="node.id !== undefined && node.id === chosenNode?.id" :add-label="addLabel(node)" @add="adding = node.missing" @choose="take(node.id) || (chosen = node.key)" />
            </g>
          </template>
        </template>
      </TreeCanvas>
      <div class="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 *:pointer-events-auto sm:top-4 sm:left-4" :class="(chosenPerson || linkFrom !== undefined) && 'sm:right-100'">
        <BranchLegend />
        <GapToggle />
        <DraftToggle :count="count" />
        <UPopover :content="{ align: 'start' }">
          <div class="tree-float p-1"><UButton color="neutral" variant="ghost" icon="i-lucide-sliders-horizontal" size="lg" aria-label="Affichage" title="Affichage"><span class="max-sm:hidden">Affichage</span></UButton></div>
          <template #content>
            <div class="w-72 space-y-3 p-4">
              <StepperField v-model="settings.up" label="Générations au-dessus" :max="MAX_UP" />
              <StepperField v-model="settings.down" label="Générations en dessous" :max="MAX_DOWN" />
              <USwitch v-model="settings.hasCollaterals" label="Frères et sœurs, oncles et tantes" />
            </div>
          </template>
        </UPopover>
        <RootButton v-if="summary.root" :name="summary.root.name" @show="showRoot(summary.root.id)" />
      </div>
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
