<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/tree/ancestors.ts'
import { APP_NAME } from '../../../core/app.ts'
import { hasChildren } from '../../../core/tree/compact.ts'
import { descendantsOf, firstForebear } from '../../../core/tree/descendants.ts'
import { layoutDescent, MAX_DESCENT } from '../../../core/views/descent-view.ts'
import { FAMILY_CARD, type FamilyNode } from '../../../core/views/family-block.ts'
import { isDraftId } from '../../../core/tree/drafts.ts'
import { displayName } from '../../../core/text/names.ts'
import type { Box } from '../../../core/views/tree-drawing.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { useBranchColors } from '../ui/branch-colors.ts'
import DraftDialog from '../components/proposals/DraftDialog.vue'
import FamilyCard from '../components/drawing/FamilyCard.vue'
import LinkPrompt from '../components/drawing/LinkPrompt.vue'
import MissingTree from '../components/research/MissingTree.vue'
import PersonPanel from '../components/person/PersonPanel.vue'
import PersonPicker from '../components/editor/PersonPicker.vue'
import TreeCanvas from '../components/drawing/TreeCanvas.vue'
import TreeTools from '../components/drawing/TreeTools.vue'
import { useDrawnTree } from '../data/drafts.ts'
import { useLinkPick } from '../ui/link-pick.ts'
import { useMissing } from '../data/missing.ts'
import { rootOf } from '../data/root.ts'
import { stored } from '../data/stored.ts'
import { plural, summaryOf } from '../data/trees.ts'

const LOWEST = 2
/** Réglage gardé d'une descendance à l'autre, même s'il dépasse ce que celle-ci contient. */
const wanted = stored<number>('descendance.generations', 4, (value): value is number => Number.isInteger(value) && Number(value) >= LOWEST)

const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { tree, official, error, reload, count, draft, waiting } = useDrawnTree(() => treeId)
const { ancestors, kept } = useAncestorFilter(() => treeId, tree)
const { colorOf } = useBranchColors()
const { gapLabels, isSpotlit } = useMissing(() => treeId)

/** Sans personne demandée, on part du plus lointain ancêtre de la racine. Garde le dernier dessin pendant que la page change. */
const centerId = computed<number | undefined>((previous) => {
  if (route.name !== 'descent') return previous
  if (route.params.personId) return Number(route.params.personId)
  const rootId = summary.value?.root?.id
  return rootId !== undefined && official.value ? firstForebear(official.value, rootId) : undefined
})
const center = computed(() => tree.value?.personOf.get(centerId.value ?? 0))
const descent = computed(() => (tree.value && centerId.value !== undefined ? descendantsOf(tree.value, centerId.value) : undefined))

const highest = computed(() => Math.min(MAX_DESCENT, Math.max(LOWEST, descent.value?.generations ?? 1)))
const shown = computed(() => Math.min(wanted.value, highest.value))
const choices = computed(() => Array.from({ length: highest.value - LOWEST + 1 }, (_, index) => ({ value: index + LOWEST, label: plural(index + LOWEST, 'génération') })))
const layout = computed(() =>
  tree.value && descent.value ? layoutDescent(tree.value, descent.value, { generations: shown.value, kept: kept.value, ancestors: ancestors.value }) : undefined)

const boxOf = ({ x, y }: FamilyNode): Box => ({ x: x - FAMILY_CARD.width / 2, y, ...FAMILY_CARD })
const cards = computed(() => (layout.value?.nodes ?? []).map((node) => ({ ...boxOf(node), color: colorOf(node.branch), isMain: node.isCenter })))
const focus = computed(() => boxOf(layout.value!.nodes.find(({ isCenter }) => isCenter)!))
const name = computed(() =>
  ['descendance', treeId, tree.value?.importedAt, centerId.value, shown.value, kept.value ? layout.value?.nodes.map(({ key }) => key).join() : ''].join('.'))

/** Personne dont on lit les propositions. */
const reviewing = ref<number>()
const chosen = ref<string>()
const chosenNode = computed(() => layout.value?.nodes.find(({ key }) => key === chosen.value))
const chosenPerson = computed(() => tree.value?.personOf.get(chosenNode.value?.id ?? 0))
watch(centerId, () => {
  chosen.value = undefined
})
const { first: linkFrom, take } = useLinkPick(treeId)
const canvas = useTemplateRef('canvas')

const SHOWN_NUMBERS = 3
/** « N° 1.1.2 et 1.3.1 ». Vide pour un conjoint. */
function formatNumbers(numbers: readonly string[] | undefined): string {
  if (!numbers) return ''
  const others = numbers.length - SHOWN_NUMBERS
  return `N° ${numbers.slice(0, SHOWN_NUMBERS).join(', ')}${others > 0 ? ` et ${plural(others, 'autre')}` : ''}`
}
function show(node: FamilyNode | undefined) {
  if (!node) return
  chosen.value = node.key
  canvas.value?.center(boxOf(node), true, true)
}

/** Place de l'individu racine dans cette descendance. */
const rootPlace = computed(() => descent.value?.places.find(({ id }) => id === summary.value?.root?.id))
async function showRoot() {
  const { id, generation } = rootPlace.value!
  if (generation > shown.value) {
    wanted.value = generation
    // L'arbre agrandi se replace d'abord en entier.
    await nextTick()
  }
  show(layout.value?.nodes.find((node) => node.id === id && !node.firstNumber))
}

const isPicking = ref(false)
function open(id: number) {
  isPicking.value = false
  void router.push({ name: 'descent', params: { treeId, personId: id } })
}
/** Depuis une personne sans enfant, l'ancêtre dont elle descend. */
const forebearId = computed(() => {
  if (!official.value || centerId.value === undefined || descent.value?.people.size) return undefined
  const id = firstForebear(official.value, centerId.value)
  return id === centerId.value ? undefined : id
})

watchEffect(() => {
  if (route.name === 'descent' && center.value) document.title = `Descendance de ${displayName(center.value)} · ${APP_NAME}`
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <main v-else class="relative min-h-0 flex-1">
    <h1 class="sr-only">Descendance{{ center ? ` de ${displayName(center)}` : '' }}</h1>
    <UContainer v-if="error && !tree" class="py-8">
      <UAlert color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    </UContainer>
    <template v-else-if="tree && layout && descent">
      <TreeCanvas ref="canvas" :name="name" :label="`Descendance de ${displayName(center)}`" :bounds="layout.bounds" :lines="layout.lines" :cards="cards" :focus="focus" :top-room="60" :is-covered="chosenPerson !== undefined || linkFrom !== undefined" is-from-top @clear="linkFrom = chosen = undefined">
        <template #default="{ isNear, scale }">
          <template v-if="scale >= 0.14">
            <circle v-for="(dot, index) in layout.dots" :key="`union.${index}`" :cx="dot.x" :cy="dot.y" r="4" class="fill-(--ui-bg) stroke-(--tree-line)" stroke-width="1.75" />
          </template>
          <template v-for="node in layout.nodes" :key="node.key">
            <g v-if="isNear(boxOf(node))" class="tree-place" :style="{ transform: `translate(${node.x - FAMILY_CARD.width / 2}px, ${node.y}px)` }">
              <!-- De très loin, un texte illisible ne ferait que ralentir. -->
              <rect v-if="scale < 0.14" :width="FAMILY_CARD.width" :height="FAMILY_CARD.height" rx="12" :style="{ fill: node.isCenter ? 'var(--ui-primary)' : (colorOf(node.branch) ?? 'var(--tree-line)') }" />
              <FamilyCard
                v-else :node="node" :person="node.id === undefined ? undefined : tree.personOf.get(node.id)" :color="colorOf(node.branch)" :gaps="node.id === undefined ? [] : gapLabels(node.id)"
                :is-spotlit="isSpotlit" :waiting="waiting(node.id)" :is-selected="node.id !== undefined && node.id === chosenNode?.id" @choose="take(node.id) || (chosen = node.key)" @more="wanted = shown + 1"
              />
            </g>
          </template>
        </template>
        <template #tools="{ canvas: tools }">
          <TreeTools :canvas="tools" :count="count" :root="rootPlace && rootOf(tree, summary)" :has-branches="ancestors !== undefined" @root="showRoot">
            <div v-if="descent.generations > LOWEST" class="flex items-center justify-between gap-4 text-sm">
              <span aria-hidden="true">Générations</span>
              <USelect :model-value="shown" :items="choices" size="lg" class="w-44" aria-label="Générations affichées" @update:model-value="wanted = Number($event)" />
            </div>
            <UButton v-if="summary.access.canDownload && !isDraftId(centerId)" class="h-11 w-full justify-center" color="neutral" variant="subtle" icon="i-lucide-printer" :to="{ name: 'print', params: { treeId }, query: { document: 'arbre-descendance', personne: centerId } }">Imprimer</UButton>
          </TreeTools>
        </template>
      </TreeCanvas>
      <div class="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 *:pointer-events-auto sm:top-4 sm:left-4" :class="(chosenPerson || linkFrom !== undefined) && 'sm:right-100'">
        <div class="tree-float flex max-w-full items-center gap-1 p-1">
          <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-user-round-search" class="min-w-0" :aria-label="`Changer de personne de départ, ${displayName(center)}`" title="Changer de personne de départ" @click="isPicking = true">
            <span class="truncate max-sm:max-w-36">{{ displayName(center) }}</span>
          </UButton>
          <span class="pr-1 text-sm max-sm:hidden whitespace-nowrap text-muted tabular-nums" data-testid="descendant-count">{{ plural(descent.people.size, 'descendant') }}</span>
        </div>
      </div>
      <p v-if="descent.people.size === 0" class="tree-float absolute inset-x-3 bottom-20 mx-auto flex w-fit flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-sm text-default" role="status">
        Aucun enfant connu.
        <UButton v-if="forebearId !== undefined" size="lg" variant="link" class="p-0" @click="open(forebearId)">Partir de {{ displayName(tree.personOf.get(forebearId)) }}</UButton>
      </p>
      <LinkPrompt v-if="linkFrom !== undefined" :tree-id="treeId" :person-id="linkFrom" :name="displayName(tree.personOf.get(linkFrom))" @cancel="linkFrom = undefined" />
      <PersonPanel
        v-else-if="chosenPerson && chosenNode" :tree-id="treeId" :person="chosenPerson" :relation="chosenNode.relation" :color="colorOf(chosenNode.branch)"
        :number="formatNumbers(descent.numbers.get(chosenPerson.id))" :sosa="formatSosa(ancestors?.numbers.get(chosenPerson.id))" :gaps="gapLabels(chosenPerson.id)"
        can-link :has-descent="!chosenNode.isCenter && hasChildren(tree, chosenPerson.id)" :waiting="waiting(chosenPerson.id)" @proposals="reviewing = chosenPerson.id" @close="chosen = undefined" @link="linkFrom = chosenPerson.id"
      >
        <template v-if="chosenNode.firstNumber" #note>
          <p class="mt-3 text-sm text-muted">
            Descend par plusieurs lignées. Sa descendance est dessinée une fois :
            <button type="button" class="cursor-pointer font-medium text-primary underline underline-offset-4" @click="show(layout.nodes.find(({ number }) => number === chosenNode!.firstNumber))">aller au n° {{ chosenNode.firstNumber }}</button>.
          </p>
        </template>
        <template v-if="!isDraftId(chosenPerson.id)" #action>
          <UButton class="flex-1 justify-center" size="lg" color="neutral" variant="subtle" icon="i-lucide-network" :to="{ name: 'family', params: { treeId, personId: chosenPerson.id } }">Sa famille</UButton>
        </template>
      </PersonPanel>
      <DraftDialog v-if="official && count > 0" v-model:person-id="reviewing" :tree="official" :drawn="tree" :draft="draft" />
    </template>
    <UContainer v-else-if="tree && centerId !== undefined" class="py-12 text-center">
      <h2 class="text-2xl font-semibold text-highlighted">Cette personne n’est pas dans l’arbre</h2>
      <p class="mt-2 text-muted">Sa fiche a pu être supprimée, ou disparaître avec un nouvel import.</p>
    </UContainer>
    <UContainer v-else-if="tree" class="max-w-xl py-10">
      <h2 class="text-xl font-semibold text-highlighted">De qui veux-tu voir les descendants ?</h2>
      <p class="mt-1 mb-4 text-muted">Tu pourras changer de personne depuis l’arbre.</p>
      <PersonPicker :tree-id="treeId" @choose="open($event.id)" />
    </UContainer>
    <p v-else class="appear-late py-12 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>

    <UModal v-model:open="isPicking" title="Changer de personne" description="La descendance et les numéros partent de cette personne. L’individu racine ne change pas.">
      <template #body><PersonPicker :tree-id="treeId" @choose="open($event.id)" /></template>
    </UModal>
  </main>
</template>
