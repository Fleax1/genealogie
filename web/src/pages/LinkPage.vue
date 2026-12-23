<script setup lang="ts">
import { computed, ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { APP_NAME } from '../../../core/app.ts'
import { FAMILY_CARD, type FamilyNode } from '../../../core/family-view.ts'
import { layoutAlliance, layoutBlood } from '../../../core/link-view.ts'
import { isDraftId } from '../../../core/drafts.ts'
import { displayName } from '../../../core/names.ts'
import {
  bloodSentence, formatCanonical, formatCivil, fullLinkLabel, relationshipSentence, relationshipWithDrafts, type BloodLink,
} from '../../../core/relationship.ts'
import type { Box } from '../../../core/tree-drawing.ts'
import { useAncestorFilter } from '../ancestor-filter.ts'
import DraftDialog from '../components/DraftDialog.vue'
import DraftToggle from '../components/DraftToggle.vue'
import FamilyCard from '../components/FamilyCard.vue'
import MissingTree from '../components/MissingTree.vue'
import PersonPanel from '../components/PersonPanel.vue'
import PersonPicker from '../components/PersonPicker.vue'
import TreeCanvas from '../components/TreeCanvas.vue'
import { useDrawnTree } from '../drafts.ts'
import { plural, useTrees } from '../trees.ts'

type Slot = 'personId' | 'otherId'

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, official, error, reload, count, draft, waiting } = useDrawnTree(() => treeId)
const { ancestors, isOn: isFilterOn } = useAncestorFilter(() => treeId)

/** Garde les dernières personnes pendant que la page change. */
const idIn = (slot: Slot) => computed<number>((previous) => (route.name === 'link' ? Number(route.params[slot]) || 0 : (previous ?? 0)))
const ids: Record<Slot, ReturnType<typeof idIn>> = { personId: idIn('personId'), otherId: idIn('otherId') }
const people = computed(() => (['personId', 'otherId'] as const).map((slot) => ({ slot, person: tree.value?.personOf.get(ids[slot].value) })))
const isComplete = computed(() => people.value.every(({ person }) => person))

const found = computed(() => (official.value && tree.value && isComplete.value ? relationshipWithDrafts(official.value, tree.value, ids.personId.value, ids.otherId.value) : undefined))
const relationship = computed(() => found.value?.relationship)
const links = computed(() => (relationship.value?.type === 'blood' ? relationship.value.links : []))
const position = ref(0)
const link = computed(() => links.value[position.value])
const sentence = computed(() => {
  if (!tree.value || !relationship.value) return ''
  const [first, second] = [ids.personId.value, ids.otherId.value]
  return link.value ? bloodSentence(tree.value, first, second, link.value) : relationshipSentence(tree.value, first, second, relationship.value)
})
const layout = computed(() => {
  if (!tree.value || !relationship.value) return undefined
  const [first, second] = [ids.personId.value, ids.otherId.value]
  if (link.value) return layoutBlood(tree.value, first, second, link.value)
  return relationship.value.type === 'alliance' ? layoutAlliance(tree.value, first, second, relationship.value.link) : undefined
})

const facts = computed(() => {
  if (!link.value) return []
  const { up, down, ancestors: shared } = link.value
  const isDirect = up.length === 0 || down.length === 0
  return [
    { label: 'Degré civil', value: formatCivil(link.value), hint: 'Nombre de générations en remontant jusqu’à l’ancêtre commun, puis en redescendant.' },
    { label: 'Degré canonique', value: formatCanonical(link.value), hint: 'Ancien droit de l’Église, celui des dispenses de mariage : la longueur de la plus longue lignée, ou des deux quand elles sont inégales.' },
    ...(isDirect ? [] : [{ label: `Générations jusqu’${shared.length === 1 ? 'à l’ancêtre commun' : 'aux ancêtres communs'}`, value: `${up.length} et ${down.length}`, hint: 'Pour la première personne, puis pour la seconde.' }]),
  ]
})
/** Réserves à lire avec le schéma. */
const warnings = computed(() => {
  const drawn = relationship.value?.type === 'alliance' ? [relationship.value.link.left, relationship.value.link.right] : [link.value]
  const all = drawn.filter((one) => one !== undefined)
  const shown = relationship.value?.type === 'alliance' ? relationship.value.link : link.value
  return [
    ...(shown && found.value?.isDraft(shown) ? ['Ce lien passe par une proposition pas encore validée, en pointillés violets.'] : []),
    ...(found.value?.official ? [`Sans elle : ${relationshipSentence(official.value!, ids.personId.value, ids.otherId.value, found.value.official)}`] : []),
    ...(all.some(({ isHalf }) => isHalf) ? ['Demi-parenté : les deux lignées viennent d’unions différentes d’un même ancêtre.'] : []),
    ...(all.some(({ kind }) => kind === 'possible') ? ['Lien à vérifier : la filiation d’une personne du chemin est incertaine, en pointillés.'] : []),
    ...(all.some(({ kind }) => kind === 'adoptive') ? ['Le chemin passe par une adoption ou une famille d’accueil, en pointillés.'] : []),
  ]
})
const through = ({ ancestors: shared }: BloodLink) => shared.map((id) => displayName(tree.value?.personOf.get(id))).join(' et ')

const boxOf = ({ x, y }: FamilyNode): Box => ({ x: x - FAMILY_CARD.width / 2, y, ...FAMILY_CARD })
const cards = computed(() => (layout.value?.nodes ?? []).map((node) => ({ ...boxOf(node), isMain: node.isCenter })))
const focus = computed(() => boxOf(layout.value!.nodes.find(({ isCenter }) => isCenter)!))
const name = computed(() => ['lien', treeId, tree.value?.importedAt, ids.personId.value, ids.otherId.value, position.value].join('.'))

/** Personne dont on lit les propositions. */
const reviewing = ref<number>()
const chosen = ref<string>()
const chosenNode = computed(() => layout.value?.nodes.find(({ key }) => key === chosen.value))
const chosenPerson = computed(() => tree.value?.personOf.get(chosenNode.value?.id ?? 0))
watch([ids.personId, ids.otherId, () => tree.value?.importedAt], () => (position.value = 0))
watch(name, () => (chosen.value = undefined))

const picking = ref<Slot>()
const isPicking = computed({ get: () => picking.value !== undefined, set: (isOpen) => { if (!isOpen) picking.value = undefined } })
/** Personne à choisir en premier, tant que le lien n'est pas complet. */
const missing = computed(() => people.value.find(({ person }) => !person)?.slot)
function go(change: Partial<Record<Slot, number>>) {
  const next = { personId: ids.personId.value, otherId: ids.otherId.value, ...change }
  picking.value = undefined
  // Un seul paramètre peut manquer dans l'adresse : le second.
  if (next.personId) void router.push({ name: 'link', params: { treeId, personId: next.personId, otherId: next.otherId || '' } })
}
const canPickRoot = computed(() => summary.value?.root && people.value.every(({ person }) => person?.id !== summary.value?.root?.id))

watchEffect(() => {
  if (route.name === 'link') document.title = `Lien de parenté · ${APP_NAME}`
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <main v-else class="flex min-h-0 flex-1 flex-col lg:flex-row">
    <section class="shrink-0 space-y-4 overflow-y-auto border-default p-4 max-lg:border-b lg:w-104 lg:border-r lg:p-6" :class="layout && 'max-lg:max-h-[52%]'" aria-label="Lien de parenté">
      <h1 class="text-xl font-semibold tracking-tight text-highlighted max-lg:sr-only">Lien de parenté</h1>
      <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
      <p v-else-if="!tree" class="appear-late text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>
      <template v-else>
        <div class="relative grid grid-cols-2 gap-2">
          <div v-for="({ slot, person }, index) in people" :key="slot" class="flex min-w-0 flex-col rounded-lg p-3 ring ring-default" :class="index === 0 ? 'pr-5' : 'pl-5'">
            <RouterLink v-if="person" :to="{ name: 'person', params: { treeId, personId: person.id } }" class="rounded-sm leading-snug font-medium break-words text-highlighted hover:text-primary hover:underline">{{ displayName(person) }}</RouterLink>
            <span v-else class="text-muted">{{ index === 0 ? 'Première personne' : 'Seconde personne' }}</span>
            <span v-if="person?.life" class="text-sm text-muted tabular-nums">{{ person.life }}</span>
            <UButton class="mt-auto -ml-2 self-start" size="sm" variant="ghost" :aria-label="person ? `Changer ${displayName(person)}` : undefined" @click="picking = slot">{{ person ? 'Changer' : 'Choisir' }}</UButton>
          </div>
          <UButton
            v-if="isComplete" class="absolute top-1/2 left-1/2 -translate-1/2 rounded-full bg-default" color="neutral" variant="outline" size="sm" icon="i-lucide-arrow-left-right"
            aria-label="Inverser les deux personnes" title="Inverser les deux personnes" @click="go({ personId: ids.otherId.value, otherId: ids.personId.value })"
          />
        </div>

        <template v-if="missing">
          <h2 class="font-semibold text-highlighted">{{ missing === 'otherId' ? 'Lien avec qui ?' : 'De qui cherches-tu le lien ?' }}</h2>
          <UButton v-if="canPickRoot" color="neutral" variant="subtle" icon="i-lucide-house" @click="go({ [missing]: summary.root!.id })">{{ summary.root!.name }}, l’individu racine</UButton>
          <PersonPicker :key="missing" :tree-id="treeId" @choose="go({ [missing!]: $event.id })" />
        </template>
        <template v-else-if="relationship">
          <p class="text-lg leading-snug font-semibold text-balance break-words text-highlighted" role="status" data-testid="link-sentence">{{ sentence }}</p>
          <dl v-if="facts.length > 0" class="space-y-1 text-sm">
            <div v-for="fact in facts" :key="fact.label" class="flex justify-between gap-4" :title="fact.hint">
              <dt class="text-muted">{{ fact.label }}</dt>
              <dd class="shrink-0 font-medium text-default tabular-nums">{{ fact.value }}</dd>
            </div>
          </dl>
          <p v-for="warning in warnings" :key="warning" class="flex gap-2 text-sm text-default"><UIcon name="i-lucide-info" class="mt-0.5 size-4 shrink-0 text-warning" />{{ warning }}</p>
          <p v-if="relationship.type === 'blood' && relationship.couple" class="flex gap-2 text-sm text-default"><UIcon name="i-lucide-info" class="mt-0.5 size-4 shrink-0 text-muted" />Ces deux personnes ont aussi formé un couple.</p>
          <p v-if="relationship.type === 'alliance'" class="text-sm text-muted">Aucun lien de sang connu. C’est le lien le plus court par un mariage ou une union.</p>
          <p v-if="isFilterOn" class="text-sm text-muted">Recherché dans tout l’arbre, même si le filtre « Ancêtres directs » est actif.</p>

          <div v-if="links.length > 1">
            <h2 class="mb-2 text-sm font-semibold text-highlighted">{{ plural(links.length, 'lien') }}, du plus proche au plus lointain</h2>
            <ol class="space-y-1.5" aria-label="Liens">
              <li v-for="(one, index) in links" :key="index">
                <button
                  type="button" class="flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm ring hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
                  :class="index === position ? 'bg-primary/8 ring-primary' : 'ring-default'" :aria-pressed="index === position" @click="position = index"
                >
                  <span class="min-w-0">
                    <span class="font-medium text-default">{{ fullLinkLabel(tree, ids.personId.value, one) }}</span><span v-if="found?.isDraft(one)" class="text-muted">, proposition</span>
                    <span v-if="one.ancestors.length > 0 && one.up.length > 0 && one.down.length > 0" class="block break-words text-muted">par {{ through(one) }}</span>
                  </span>
                  <span class="shrink-0 text-muted tabular-nums">{{ formatCivil(one) }}</span>
                </button>
              </li>
            </ol>
          </div>
          <p v-if="relationship.type === 'blood' && relationship.isCut" class="text-sm text-muted">Il existe peut-être d’autres liens, plus lointains.</p>
        </template>
      </template>
    </section>

    <div v-if="tree && layout" class="relative min-h-0 flex-1">
      <TreeCanvas is-bare :name="name" label="Schéma du lien" :bounds="layout.bounds" :lines="layout.lines" :cards="cards" :focus="focus" @clear="chosen = undefined">
        <template #default="{ isNear }">
          <circle v-for="(dot, index) in layout.dots" :key="`union.${index}`" :cx="dot.x" :cy="dot.y" r="4" class="fill-(--ui-bg) stroke-(--tree-line)" stroke-width="1.75" />
          <template v-for="node in layout.nodes" :key="node.key">
            <g v-if="isNear(boxOf(node))" class="tree-place" :style="{ transform: `translate(${node.x - FAMILY_CARD.width / 2}px, ${node.y}px)` }">
              <FamilyCard :node="node" :person="tree.personOf.get(node.id!)" :color="undefined" :waiting="waiting(node.id)" :is-selected="node.key === chosen" @choose="chosen = node.key" />
            </g>
          </template>
        </template>
      </TreeCanvas>
      <div v-if="count > 0" class="absolute top-3 left-3"><DraftToggle :count="count" /></div>
      <PersonPanel
        v-if="chosenPerson && chosenNode" :tree-id="treeId" :person="chosenPerson" :relation="chosenNode.relation || undefined"
        :sosa="formatSosa(ancestors?.numbers.get(chosenPerson.id))" :waiting="waiting(chosenPerson.id)" @proposals="reviewing = chosenPerson.id" @close="chosen = undefined"
      >
        <template v-if="!isDraftId(chosenPerson.id)" #action>
          <UButton class="flex-1 justify-center" size="lg" color="neutral" variant="subtle" icon="i-lucide-network" :to="{ name: 'family', params: { treeId, personId: chosenPerson.id } }">Sa famille</UButton>
        </template>
      </PersonPanel>
      <DraftDialog v-if="official && count > 0" v-model:person-id="reviewing" :tree="official" :drawn="tree" :draft="draft" />
    </div>

    <UModal v-model:open="isPicking" title="Choisir une personne" description="Le lien se calcule aussitôt.">
      <template #body>
        <div class="space-y-3">
          <UButton v-if="canPickRoot" color="neutral" variant="subtle" icon="i-lucide-house" @click="go({ [picking!]: summary.root!.id })">{{ summary.root!.name }}, l’individu racine</UButton>
          <PersonPicker :tree-id="treeId" @choose="go({ [picking!]: $event.id })" />
        </div>
      </template>
    </UModal>
  </main>
</template>
