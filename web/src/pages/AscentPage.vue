<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { formatSosa } from '../../../core/tree/ancestors.ts'
import { hasChildren } from '../../../core/tree/compact.ts'
import { layoutAscent, threeGenerations, type AscentNode } from '../../../core/views/ascent-view.ts'
import { FAMILY_CARD, FOLD_WIDTH } from '../../../core/views/family-block.ts'
import { ancestorLabel } from '../../../core/tree/kinship.ts'
import { isDraftId } from '../../../core/tree/drafts.ts'
import { displayName, ofPerson } from '../../../core/text/names.ts'
import { canEdit } from '../../../core/sharing/sharing.ts'
import type { Box } from '../../../core/views/tree-drawing.ts'
import { layoutWheel, MAX_WHEEL } from '../../../core/views/wheel-view.ts'
import { UNCERTAIN_FILIATION, useAncestorFilter } from '../data/ancestor-filter.ts'
import { useBranchColors } from '../ui/branch-colors.ts'
import AscentSettings from '../components/drawing/AscentSettings.vue'
import AscentSwitch from '../components/drawing/AscentSwitch.vue'
import DraftDialog from '../components/proposals/DraftDialog.vue'
import FamilyCard from '../components/drawing/FamilyCard.vue'
import MissingTree from '../components/research/MissingTree.vue'
import LinkPrompt from '../components/drawing/LinkPrompt.vue'
import PersonPanel from '../components/person/PersonPanel.vue'
import PersonPicker from '../components/editor/PersonPicker.vue'
import TreeCanvas from '../components/drawing/TreeCanvas.vue'
import TreePlus from '../components/drawing/TreePlus.vue'
import TreeTools from '../components/drawing/TreeTools.vue'
import WheelDrawing from '../components/drawing/WheelDrawing.vue'
import WheelMap from '../components/drawing/WheelMap.vue'
import { useDrawnTree } from '../data/drafts.ts'
import { rootOf, useRoot } from '../data/root.ts'
import { isPhone } from '../ui/screen.ts'
import { stored } from '../data/stored.ts'
import { useLinkPick } from '../ui/link-pick.ts'
import { useMissing } from '../data/missing.ts'
import { formatNumber, plural, summaryOf } from '../data/trees.ts'

const LOWEST = 2
/** Hauteur prise en haut par « Arbre » et « Roue ». */
const TOP_ROOM = 64
const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= LOWEST
/** Réglages gardés d'un arbre à l'autre, même s'ils dépassent ce que celui-ci contient. Trois générations tiennent sur un téléphone, quatre sur un ordinateur. */
const ofTree = isPhone.value ? stored<number>('ascendance.generations.telephone', 3, isCount) : stored<number>('ascendance.generations', 4, isCount)
const ofWheel = stored<number>('roue.generations', 5, isCount)
const hasSosa = stored<boolean>('ascendance.sosa', false, (value) => typeof value === 'boolean')

const route = useRoute()
const treeId = Number(route.params.treeId)
/** Arbre ou roue. Garde le dernier dessin pendant que la page change. */
const isWheel = computed<boolean>((previous) => (route.name === 'wheel' ? true : route.name === 'ascent' ? false : (previous ?? false)))
const summary = computed(() => summaryOf(treeId))
const { tree, official, error, reload, count, draft, waiting } = useDrawnTree(() => treeId)
const { ancestors, kept, generations } = useAncestorFilter(() => treeId, tree)
const { colorOf } = useBranchColors()
const { gapLabels, isSpotlit } = useMissing(() => treeId)
const { chooseRoot: saveRoot } = useRoot(treeId)

/** Générations ouvertes avec « +2 », en plus du réglage. Le retour à la racine les referme. */
const further = ref(0)
const highest = computed(() => Math.min(Math.max(LOWEST, generations.value), isWheel.value ? MAX_WHEEL : Infinity))
const wanted = computed({
  get: () => (isWheel.value ? ofWheel.value : ofTree.value + further.value),
  set: (value) => {
    further.value = 0
    if (isWheel.value) ofWheel.value = value
    else ofTree.value = value
  },
})
const shown = computed(() => Math.min(wanted.value, highest.value))
const choices = computed(() => Array.from({ length: highest.value - LOWEST + 1 }, (_, index) => ({ value: index + LOWEST, label: plural(index + LOWEST, 'génération') })))

const layout = computed(() => (isWheel.value || !tree.value || !ancestors.value ? undefined : layoutAscent(tree.value, ancestors.value, { generations: shown.value, kept: kept.value })))
const wheel = computed(() => (isWheel.value && tree.value && ancestors.value ? layoutWheel(tree.value, ancestors.value.rootId, { generations: shown.value, kept: kept.value }) : undefined))
const boxOf = ({ x, y }: AscentNode): Box => ({ x, y, ...FAMILY_CARD })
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
/** « +2 » : une génération de plus, et l'écran avance d'un cran vers cette branche. */
async function openParents({ sosa }: AscentNode) {
  further.value++
  // L'arbre agrandi se replace d'abord.
  await nextTick()
  const box = layout.value && threeGenerations(layout.value.nodes, sosa > 1n ? sosa >> 1n : sosa)
  if (box) canvas.value?.frameOn(box)
}
function showRoot() {
  if (further.value === 0 || isWheel.value) canvas.value?.center()
  else further.value = 0
}
/** Ce que la carte de la vue famille attend. */
const cardOf = (node: AscentNode) => ({
  key: String(node.sosa), x: node.x, y: node.y, sex: node.sex, relation: relationOf(node), isCenter: node.sosa === 1n,
  isRepeated: node.firstSosa !== undefined, firstNumber: node.firstSosa === undefined ? undefined : String(node.firstSosa), isOutside: node.isOutside === true, isDraft: node.isDraft === true,
})
const relationOf = ({ sosa, generation, sex }: { sosa: bigint; generation: number; sex?: string | undefined }) => (sosa === 1n ? 'Individu racine' : ancestorLabel(generation - 1, sex))

const isCovered = computed(() => chosenPerson.value !== undefined || linkFrom.value !== undefined)
const isPickingRoot = ref(false)
async function chooseRoot(person: { id: number }) {
  if (await saveRoot(person)) isPickingRoot.value = false
}
watch(() => ancestors.value?.rootId, () => {
  further.value = 0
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
      <TreeCanvas v-if="wheel" ref="canvas" key="wheel" :name="name" :label="`Roue d’ascendance de ${summary.root?.name}`" :bounds="wheel.bounds" :lines="[]" :cards="[]" :focus="wheel.sectors[0]!.box" :top-room="TOP_ROOM" :is-covered="isCovered" is-whole @clear="linkFrom = chosen = undefined">
        <template #default="{ isNear, scale }">
          <WheelDrawing :tree="tree" :sectors="wheel.sectors" :is-near="isNear" :scale="scale" :chosen-id="chosenSector?.id" :gap-labels="gapLabels" :is-spotlit="isSpotlit" @choose="(sector) => take(sector.id) || (chosen = sector.sosa)" />
        </template>
        <template #map><WheelMap :sectors="wheel.sectors" /></template>
        <template #tools="{ canvas: tools }">
          <TreeTools :canvas="tools" :count="count" :root="rootOf(tree, summary)" has-branches #="{ close }" @root="showRoot">
            <AscentSettings v-model:generations="wanted" v-model:sosa="hasSosa" :shown="shown" :choices="choices" :is-wheel="isWheel" :summary="summary" @root="close(), (isPickingRoot = true)" />
          </TreeTools>
        </template>
      </TreeCanvas>
      <TreeCanvas v-else-if="layout" ref="canvas" key="tree" :name="name" :label="`Ascendance de ${summary.root?.name}`" :bounds="layout.bounds" :lines="layout.lines" :cards="cards" :focus="boxOf(layout.nodes[0]!)" :anchor="0.3" :start="threeGenerations(layout.nodes, 1n)" :top-room="TOP_ROOM" :is-covered="isCovered" @clear="linkFrom = chosen = undefined">
        <template #default="{ isNear, scale }">
          <template v-for="node in layout.nodes" :key="String(node.sosa)">
            <g v-if="isNear(boxOf(node))" class="tree-place" :style="{ transform: `translate(${node.x}px, ${node.y}px)` }">
              <!-- De très loin, un texte illisible ne ferait que ralentir. -->
              <rect v-if="scale < 0.14" :width="FAMILY_CARD.width" :height="FAMILY_CARD.height" rx="12" :style="{ fill: colorOf(node.branch) ?? 'var(--tree-line)' }" />
              <FamilyCard v-else :node="cardOf(node)" :sosa="node.sosa" :has-sosa="hasSosa" :person="tree.personOf.get(node.id)" :color="colorOf(node.branch)" :gaps="gapLabels(node.id)" :is-spotlit="isSpotlit" :waiting="waiting(node.id)" :is-selected="node.id === chosenNode?.id" @choose="take(node.id) || (chosen = node.sosa)" />
              <g v-if="node.hiddenParents && scale >= 0.14">
                <path class="tree-lines" :d="`M${FAMILY_CARD.width} ${FAMILY_CARD.height / 2}h${FOLD_WIDTH - 32}`" :style="{ stroke: colorOf(node.branch), strokeWidth: 2.5 }" />
                <TreePlus :count="node.hiddenParents" :x="FAMILY_CARD.width + FOLD_WIDTH - 16" :y="FAMILY_CARD.height / 2" :label="`Afficher les parents ${ofPerson(displayName(tree.personOf.get(node.id)))}`" @open="openParents(node)" />
              </g>
            </g>
          </template>
        </template>
        <template #tools="{ canvas: tools }">
          <TreeTools :canvas="tools" :count="count" :root="rootOf(tree, summary)" has-branches #="{ close }" @root="showRoot">
            <AscentSettings v-model:generations="wanted" v-model:sosa="hasSosa" :shown="shown" :choices="choices" :is-wheel="isWheel" :summary="summary" @root="close(), (isPickingRoot = true)" />
          </TreeTools>
        </template>
      </TreeCanvas>
      <AscentSwitch :tree-id="treeId" :is-wheel="isWheel" class="absolute inset-x-3 top-3 md:inset-x-auto md:top-4 md:left-4" />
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
