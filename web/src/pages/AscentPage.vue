<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { hasChildren } from '../../../core/compact.ts'
import { ASCENT_CARD, layoutAscent, type AscentNode } from '../../../core/ascent-view.ts'
import { ancestorLabel } from '../../../core/kinship.ts'
import { isDraftId } from '../../../core/drafts.ts'
import { displayName } from '../../../core/names.ts'
import { canEdit } from '../../../core/sharing.ts'
import type { Box } from '../../../core/tree-drawing.ts'
import { layoutWheel, MAX_WHEEL } from '../../../core/wheel-view.ts'
import { UNCERTAIN_FILIATION, useAncestorFilter } from '../ancestor-filter.ts'
import { useBranchColors } from '../branch-colors.ts'
import AscentCard from '../components/AscentCard.vue'
import AscentSwitch from '../components/AscentSwitch.vue'
import BranchLegend from '../components/BranchLegend.vue'
import DraftDialog from '../components/DraftDialog.vue'
import DraftToggle from '../components/DraftToggle.vue'
import MissingTree from '../components/MissingTree.vue'
import GapToggle from '../components/GapToggle.vue'
import LinkPrompt from '../components/LinkPrompt.vue'
import PersonPanel from '../components/PersonPanel.vue'
import PersonPicker from '../components/PersonPicker.vue'
import RootButton from '../components/RootButton.vue'
import TreeCanvas from '../components/TreeCanvas.vue'
import WheelDrawing from '../components/WheelDrawing.vue'
import WheelMap from '../components/WheelMap.vue'
import { useDrawnTree } from '../drafts.ts'
import { useRoot } from '../root.ts'
import { stored } from '../stored.ts'
import { useLinkPick } from '../link-pick.ts'
import { useMissing } from '../missing.ts'
import { formatNumber, plural, useTrees } from '../trees.ts'

const LOWEST = 2
/** Réglage gardé d'un arbre à l'autre, même s'il dépasse ce que celui-ci contient. */
const wanted = stored<number>('ascendance.generations', 5, (value): value is number => Number.isInteger(value) && Number(value) >= LOWEST)

const { trees } = useTrees()
const route = useRoute()
const treeId = Number(route.params.treeId)
/** Arbre ou roue. Garde le dernier dessin pendant que la page change. */
const isWheel = computed<boolean>((previous) => (route.name === 'wheel' ? true : route.name === 'ascent' ? false : (previous ?? false)))
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, official, error, reload, count, draft, waiting } = useDrawnTree(() => treeId)
const { ancestors, kept, generations } = useAncestorFilter(() => treeId, tree)
const { colorOf } = useBranchColors()
const { gapLabels, isSpotlit } = useMissing(() => treeId)
const { chooseRoot: saveRoot } = useRoot(treeId)

const highest = computed(() => Math.min(Math.max(LOWEST, generations.value), isWheel.value ? MAX_WHEEL : Infinity))
const shown = computed(() => Math.min(wanted.value, highest.value))
const choices = computed(() => Array.from({ length: highest.value - LOWEST + 1 }, (_, index) => ({ value: index + LOWEST, label: plural(index + LOWEST, 'génération') })))

const layout = computed(() => (isWheel.value || !tree.value || !ancestors.value ? undefined : layoutAscent(tree.value, ancestors.value, { generations: shown.value, kept: kept.value })))
const wheel = computed(() => (isWheel.value && tree.value && ancestors.value ? layoutWheel(tree.value, ancestors.value.rootId, { generations: shown.value, kept: kept.value }) : undefined))
const boxOf = ({ x, y }: AscentNode): Box => ({ x, y, ...ASCENT_CARD })
const cards = computed(() => (layout.value?.nodes ?? []).map((node) => ({ ...boxOf(node), color: colorOf(node.branch), isMain: node.sosa === 1n })))
const name = computed(() =>
  [isWheel.value ? 'roue' : 'ascendance', treeId, tree.value?.importedAt, ancestors.value?.rootId, shown.value, kept.value ? (wheel.value?.sectors ?? layout.value?.nodes)?.map(({ sosa }) => sosa).join() : ''].join('.'))

const { first: linkFrom, take } = useLinkPick(treeId)
const canvas = useTemplateRef('canvas')
/** Personne dont on lit les propositions. */
const reviewing = ref<number>()
const chosen = ref<bigint>()
const chosenNode = computed(() => layout.value?.nodes.find(({ sosa }) => sosa === chosen.value))
const chosenSector = computed(() => wheel.value?.sectors.find(({ sosa }) => sosa === chosen.value))
const chosenPlace = computed(() => chosenNode.value ?? chosenSector.value)
const chosenPerson = computed(() => tree.value?.personOf.get(chosenPlace.value?.id ?? 0))
function showFirst(sosa: bigint) {
  const node = layout.value?.nodes.find((one) => one.sosa === sosa)
  if (!node) return
  chosen.value = sosa
  canvas.value?.center(boxOf(node), true, true)
}
const relationOf = ({ sosa, generation, sex }: { sosa: bigint; generation: number; sex?: string | undefined }) => (sosa === 1n ? 'Individu racine' : ancestorLabel(generation - 1, sex))

const isPickingRoot = ref(false)
async function chooseRoot(person: { id: number }) {
  if (await saveRoot(person)) isPickingRoot.value = false
}
watch(() => ancestors.value?.rootId, () => {
  chosen.value = undefined
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <main v-else class="relative min-h-0 flex-1">
    <h1 class="sr-only">{{ isWheel ? 'Roue d’ascendance' : 'Ascendance' }}{{ summary.root ? ` de ${summary.root.name}` : '' }}</h1>
    <UContainer v-if="error && !tree" class="py-8">
      <UAlert color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    </UContainer>
    <template v-else-if="tree && (layout?.nodes.length || wheel?.sectors.length)">
      <TreeCanvas v-if="wheel" ref="canvas" key="wheel" :name="name" :label="`Roue d’ascendance de ${summary.root?.name}`" :bounds="wheel.bounds" :lines="[]" :cards="[]" :focus="wheel.sectors[0]!.box" is-whole @clear="linkFrom = chosen = undefined">
        <template #default="{ isNear, scale }">
          <WheelDrawing :tree="tree" :sectors="wheel.sectors" :is-near="isNear" :scale="scale" :chosen-id="chosenSector?.id" :gap-labels="gapLabels" :is-spotlit="isSpotlit" @choose="(sector) => take(sector.id) || (chosen = sector.sosa)" />
        </template>
        <template #map><WheelMap :sectors="wheel.sectors" /></template>
      </TreeCanvas>
      <TreeCanvas v-else-if="layout" ref="canvas" key="tree" :name="name" :label="`Ascendance de ${summary.root?.name}`" :bounds="layout.bounds" :lines="layout.lines" :cards="cards" :focus="boxOf(layout.nodes[0]!)" :anchor="0.3" @clear="linkFrom = chosen = undefined">
        <template #default="{ isNear, scale }">
          <template v-for="node in layout.nodes" :key="String(node.sosa)">
            <g v-if="isNear(boxOf(node))" class="tree-place" :style="{ transform: `translate(${node.x}px, ${node.y}px)` }">
              <!-- De très loin, un texte illisible ne ferait que ralentir. -->
              <rect v-if="scale < 0.14" :width="ASCENT_CARD.width" :height="ASCENT_CARD.height" rx="14" :style="{ fill: colorOf(node.branch) ?? 'var(--tree-line)' }" />
              <AscentCard v-else :node="node" :person="tree.personOf.get(node.id)!" :color="colorOf(node.branch)" :gaps="gapLabels(node.id)" :is-spotlit="isSpotlit" :waiting="waiting(node.id)" :is-selected="node.id === chosenNode?.id" @choose="take(node.id) || (chosen = node.sosa)" @more="wanted = shown + 1" />
            </g>
          </template>
        </template>
      </TreeCanvas>
      <div class="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 *:pointer-events-auto sm:top-4 sm:left-4" :class="(chosenPerson || linkFrom !== undefined) && 'sm:right-100'">
        <AscentSwitch :tree-id="treeId" :is-wheel="isWheel" />
        <BranchLegend />
        <GapToggle />
        <DraftToggle :count="count" />
        <div class="tree-float flex items-center gap-1 p-1">
          <USelect :model-value="shown" :items="choices" size="lg" variant="ghost" class="w-40" aria-label="Générations affichées" @update:model-value="wanted = Number($event)" />
          <UButton v-if="canEdit(summary.access)" color="neutral" variant="ghost" size="lg" icon="i-lucide-flag" aria-label="Changer de racine" title="Changer de racine" @click="isPickingRoot = true"><span class="max-2xl:hidden">Changer de racine</span></UButton>
          <UButton v-if="summary.access.canDownload && summary.root" color="neutral" variant="ghost" size="lg" icon="i-lucide-printer" aria-label="Imprimer la liste d’ascendance" title="Imprimer la liste d’ascendance" :to="{ name: 'print', params: { treeId }, query: { document: 'ascendance', personne: summary.root.id } }" />
        </div>
        <RootButton v-if="summary.root" :name="summary.root.name" @show="canvas?.center()" />
      </div>
      <LinkPrompt v-if="linkFrom !== undefined" :tree-id="treeId" :person-id="linkFrom" :name="displayName(tree.personOf.get(linkFrom))" @cancel="linkFrom = undefined" />
      <PersonPanel
        v-else-if="chosenPerson && chosenPlace" :tree-id="treeId" :person="chosenPerson" :relation="relationOf(chosenPlace)" :color="colorOf(chosenPlace.branch)"
        :sosa="formatSosa(ancestors?.numbers.get(chosenPerson.id))" :gaps="gapLabels(chosenPerson.id)" can-link :has-descent="hasChildren(tree, chosenPerson.id)" :waiting="waiting(chosenPerson.id)" @proposals="reviewing = chosenPerson.id" @close="chosen = undefined" @link="linkFrom = chosenPerson.id"
      >
        <template v-if="chosenNode?.firstSosa || chosenSector?.isRepeated || ancestors?.uncertain.has(chosenPerson.id)" #note>
          <p v-if="chosenNode?.firstSosa" class="mt-3 text-sm text-muted">
            Présent sur plusieurs branches. Son ascendance est dessinée une fois :
            <button type="button" class="cursor-pointer font-medium text-primary underline underline-offset-4" @click="showFirst(chosenNode!.firstSosa!)">aller au Sosa {{ formatNumber(chosenNode.firstSosa) }}</button>.
          </p>
          <p v-if="chosenSector?.isRepeated" class="mt-3 text-sm text-muted">Présent à plusieurs places de la roue, toutes entourées.</p>
          <p v-if="ancestors?.uncertain.has(chosenPerson.id)" class="mt-3 text-sm text-muted">{{ UNCERTAIN_FILIATION }}</p>
        </template>
        <template v-if="!isDraftId(chosenPerson.id)" #action>
          <UButton class="flex-1 justify-center" size="lg" color="neutral" variant="subtle" icon="i-lucide-network" :to="{ name: 'family', params: { treeId, personId: chosenPerson.id } }">Sa famille</UButton>
        </template>
      </PersonPanel>
      <DraftDialog v-if="official && count > 0" v-model:person-id="reviewing" :tree="official" :drawn="tree" :draft="draft" />
    </template>
    <p v-else-if="tree && !canEdit(summary.access)" class="px-4 py-12 text-center text-muted">L’ascendance s’affichera quand le propriétaire de l’arbre aura choisi l’individu racine.</p>
    <UContainer v-else-if="tree" class="max-w-xl py-10">
      <h2 class="text-xl font-semibold text-highlighted">De qui veux-tu voir les ancêtres ?</h2>
      <p class="mt-1 mb-4 text-muted">Cette personne devient l’individu racine, le Sosa 1. Tu pourras en changer.</p>
      <PersonPicker :tree-id="treeId" @choose="chooseRoot" />
    </UContainer>
    <p v-else class="appear-late py-12 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>

    <UModal v-model:open="isPickingRoot" title="Changer de racine" description="La numérotation, l’ascendance et le filtre partent de cette personne.">
      <template #body><PersonPicker :tree-id="treeId" @choose="chooseRoot" /></template>
    </UModal>
  </main>
</template>
