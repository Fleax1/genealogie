<script setup lang="ts">
import { computed, ref, useTemplateRef, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/tree/ancestors.ts'
import { APP_NAME } from '../../../core/app.ts'
import { hasChildren } from '../../../core/tree/compact.ts'
import { lifePath } from '../../../core/places/map-events.ts'
import { orderPair, pairOf } from '../../../core/merge/duplicates.ts'
import { displayName } from '../../../core/text/names.ts'
import { canEdit, canModify, canPropose, isOwner } from '../../../core/sharing/sharing.ts'
import { relativeActions, type ActionGroup, type MenuAction } from '../ui/actions.ts'
import ActionMenu from '../components/app/ActionMenu.vue'
import DeletePerson from '../components/editor/DeletePerson.vue'
import MissingTree from '../components/research/MissingTree.vue'
import OtherTreePicker from '../components/merge/OtherTreePicker.vue'
import PersonDisc from '../components/person/PersonDisc.vue'
import PersonPicker from '../components/editor/PersonPicker.vue'
import PersonSheet from '../components/person/PersonSheet.vue'
import RootLink from '../components/app/RootLink.vue'
import { UNCERTAIN_FILIATION, useAncestorFilter } from '../data/ancestor-filter.ts'
import { useRoot } from '../data/root.ts'
import { matchKey, useLinks } from '../data/same-person.ts'
import { useTreeData } from '../data/tree-data.ts'
import { summaryOf, useTrees } from '../data/trees.ts'

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
/** Garde la dernière fiche pendant que la page change. */
const personId = computed<number>((previous) => (route.name === 'person' ? Number(route.params.personId) : (previous ?? 0)))
const summary = computed(() => summaryOf(treeId))
const { tree, error, reload } = useTreeData(() => treeId)
const person = computed(() => tree.value?.personOf.get(personId.value))
const { ancestors, kept } = useAncestorFilter(() => treeId)
const sosa = computed(() => formatSosa(ancestors.value?.numbers.get(personId.value)))
const { chooseRoot } = useRoot(treeId)
const sheet = useTemplateRef('sheet')
const isDeleting = ref(false)
const isMerging = ref(false)
function compare(other: { id: number }) {
  isMerging.value = false
  const [keptId, otherId] = orderPair(tree.value!, pairOf(personId.value, other.id), summary.value?.root?.id)
  void router.push({ name: 'merge', params: { treeId, keptId, otherId } })
}
const isLinking = ref(false)
const { others } = useLinks(() => treeId)
function compareAcross(otherId: number) {
  isLinking.value = false
  void router.push({ name: 'same-person', params: { treeId }, query: { paire: matchKey(personId.value, otherId) } })
}
const mayModify = computed(() => summary.value && canModify(summary.value.access))
const mayPropose = computed(() => summary.value && canPropose(summary.value.access))
const hasPlaces = computed(() => tree.value && lifePath(tree.value, personId.value).length > 0)
/** Un autre arbre à soi, même vide, peut recevoir une copie. */
const mayCopy = computed(() => summary.value && isOwner(summary.value.access) && trees.value.some((one) => one.id !== treeId && isOwner(one.access)))
const isRoot = computed(() => summary.value?.root?.id === personId.value)

const treeParams = { treeId }
const here = computed(() => ({ treeId, personId: personId.value }))
const about = computed(() => ({ personne: personId.value }))
const only = (isShown: unknown, action: MenuAction) => (isShown ? [action] : [])
/** Tout ce qu'une fiche permet, sauf ce qui a déjà son bouton. */
const actions = computed<ActionGroup[]>(() => {
  const [one, access] = [person.value, summary.value?.access]
  if (!tree.value || !one || !access) return []
  const isShown = !one.isHidden
  return [
    { title: 'Voir', actions: [
      ...only(hasChildren(tree.value, one.id), { label: 'Sa descendance', icon: 'i-lucide-list-tree', to: { name: 'descent', params: here.value } }),
      { label: 'Lien avec une autre personne', icon: 'i-lucide-waypoints', to: { name: 'link', params: here.value } },
      ...only(hasPlaces.value, { label: 'Voir sur la carte', icon: 'i-lucide-map', to: { name: 'map', params: treeParams, query: about.value } }),
      ...only(access.canDownload && isShown, { label: 'Imprimer', icon: 'i-lucide-printer', to: { name: 'print', params: treeParams, query: { document: 'fiche', ...about.value } } }),
    ] },
    { title: 'Compléter', actions: [
      ...only(mayPropose.value, { label: 'Proposer un nom', icon: 'i-lucide-pencil', onSelect: () => sheet.value?.editIdentity() }),
      ...only(mayModify.value, { label: 'Modifier le nom', icon: 'i-lucide-pencil', onSelect: () => sheet.value?.editIdentity() }),
      ...only(isOwner(access), { label: 'Énigme', icon: 'i-lucide-puzzle', to: { name: 'cases', params: treeParams, query: about.value } }),
      ...only(others.value.length > 0 && isShown, { label: 'Relier à un autre arbre', icon: 'i-lucide-link-2', onSelect: () => (isLinking.value = true) }),
      ...only(mayCopy.value, { label: 'Copier vers un autre arbre', icon: 'i-lucide-copy-plus', to: { name: 'copy', params: here.value } }),
    ] },
    { title: 'Gérer', actions: [
      ...only(mayModify.value, { label: 'Historique', icon: 'i-lucide-history', to: { name: 'history', params: treeParams, query: about.value } }),
      ...only(!isRoot.value && isShown && canEdit(access), { label: 'Définir comme racine', icon: 'i-lucide-flag', onSelect: () => void chooseRoot({ id: one.id }) }),
      ...only(mayModify.value && tree.value.people.length > 1 && isShown, { label: 'Fusionner avec une autre fiche', icon: 'i-lucide-merge', onSelect: () => (isMerging.value = true) }),
      ...only(mayModify.value, { label: 'Supprimer la fiche', icon: 'i-lucide-trash-2', isDanger: true, onSelect: () => (isDeleting.value = true) }),
    ] },
  ]
})
const additions = computed<ActionGroup[]>(() => [
  { title: 'Un proche', actions: relativeActions(personId.value, (target) => sheet.value?.addRelative(target)) },
  { title: 'Sur sa fiche', actions: [
    { label: 'Événement', icon: 'i-lucide-calendar-plus', onSelect: () => sheet.value?.addEvent() },
    ...only(mayModify.value, { label: 'Photo', icon: 'i-lucide-image-plus', isImmediate: true, onSelect: () => sheet.value?.addPhoto() }),
    ...only(mayModify.value, { label: 'Acte', icon: 'i-lucide-file-plus-2', to: { name: 'act-entry', params: treeParams, query: about.value } }),
    { label: 'Note', icon: 'i-lucide-notebook-pen', onSelect: () => sheet.value?.editNotes() },
  ] },
])

/** Écran d'où l'on vient, quand c'est une autre fiche ou la liste de cet arbre. */
const previous = computed(() => {
  // Relu à chaque changement d'adresse : l'historique du navigateur n'est pas réactif.
  const back: unknown = route.fullPath && window.history.state?.back
  if (typeof back !== 'string') return undefined
  const { name, params } = router.resolve(back)
  if (name === 'same-person') return 'Retour à la comparaison'
  if (Number(params.treeId) !== treeId) {
    // Une fiche reliée à celle-ci, dans un autre arbre.
    const from = name === 'person' ? summaryOf(Number(params.treeId)) : undefined
    return from && `Retour à l’arbre « ${from.name} »`
  }
  if (name === 'copy') return 'Retour à la copie'
  if (name === 'people') return 'Retour à la liste'
  if (name === 'missing') return 'Retour aux informations manquantes'
  if (name === 'checks') return 'Retour aux incohérences'
  if (name === 'duplicates') return 'Retour aux doublons'
  if (name === 'merge') return 'Retour à la comparaison'
  if (name === 'statistics') return 'Retour aux statistiques'
  if (name === 'family') return 'Retour à la vue famille'
  if (name === 'ascent') return 'Retour à l’ascendance'
  if (name === 'wheel') return 'Retour à la roue'
  if (name === 'descent') return 'Retour à la descendance'
  if (name === 'link') return 'Retour au lien de parenté'
  if (name === 'map') return 'Retour à la carte'
  if (name === 'history') return 'Retour à l’historique'
  if (name === 'acts') return 'Retour aux actes'
  if (name === 'research') return 'Retour aux prochains actes'
  if (name === 'missing-acts') return 'Retour aux actes manquants'
  if (name === 'journal') return 'Retour au journal'
  if (name === 'cases') return 'Retour aux énigmes'
  if (name === 'case') return 'Retour à l’énigme'
  if (name === 'tree') return 'Retour à l’accueil de l’arbre'
  if (name === 'print') return 'Retour à l’impression'
  if (name === 'act') return 'Retour à l’acte'
  const from = name === 'person' ? tree.value?.personOf.get(Number(params.personId)) : undefined
  return from && `Retour à ${displayName(from)}`
})

watchEffect(() => {
  if (route.name === 'person' && person.value) document.title = `${displayName(person.value)} · ${APP_NAME}`
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-5 pt-3 pb-10 sm:py-6">
    <UButton v-if="previous" class="-ml-2.5" color="neutral" variant="ghost" icon="i-lucide-arrow-left" @click="router.back()">{{ previous }}</UButton>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="tree && person">
      <header>
        <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
          <div class="min-w-0">
            <div class="flex items-center gap-4.5">
              <component
                :is="mayModify ? 'button' : 'div'" v-bind="mayModify ? { type: 'button', 'aria-label': 'Ajouter une photo', title: 'Ajouter une photo' } : {}"
                class="relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" :class="mayModify && 'cursor-pointer'" @click="mayModify && sheet?.addPhoto()"
              >
                <svg class="size-22 sm:size-24" viewBox="0 0 56 56" aria-hidden="true"><PersonDisc :person="person" :sex="person.sex" :cx="28" :cy="28" :r="28" /></svg>
                <span v-if="mayModify" class="absolute -right-1 -bottom-1 grid size-8 place-items-center rounded-full bg-default text-highlighted shadow-md ring ring-default"><UIcon name="i-lucide-camera" class="size-4" /></span>
              </component>
              <div class="min-w-0">
                <h1 class="text-[1.625rem] leading-tight font-bold tracking-tight text-balance break-words text-highlighted sm:text-3xl">{{ displayName(person) }}</h1>
                <p v-if="person.life" class="mt-1 text-muted tabular-nums">{{ person.life }}</p>
              </div>
            </div>
            <div class="mt-4 space-y-1">
              <p v-if="isRoot" class="font-medium text-primary"><span>Individu racine</span><template v-if="sosa">, {{ sosa }}</template></p>
              <RootLink v-else-if="summary.root" :tree="tree" :person-id="personId" :root-id="summary.root.id" :sosa="sosa" />
              <p v-if="ancestors?.uncertain.has(personId)" class="text-sm text-muted">{{ UNCERTAIN_FILIATION }}</p>
            </div>
          </div>
          <div class="flex shrink-0 gap-2 sm:w-md">
            <UButton class="h-11.5 flex-1 justify-center rounded-xl text-[0.9375rem] font-semibold" icon="i-lucide-users-round" :to="{ name: 'family', params: { treeId, personId } }">Sa famille</UButton>
            <ActionMenu v-if="mayModify || mayPropose" :title="mayPropose ? 'Proposer' : 'Ajouter'" :groups="additions">
              <UButton class="h-11.5 flex-1 justify-center rounded-xl text-[0.9375rem] font-semibold" color="neutral" variant="outline" icon="i-lucide-plus">{{ mayPropose ? 'Proposer' : 'Ajouter' }}</UButton>
            </ActionMenu>
            <ActionMenu :title="displayName(person)" :groups="actions">
              <UButton class="size-11.5 shrink-0 justify-center rounded-xl" color="neutral" variant="outline" icon="i-lucide-ellipsis" aria-label="Toutes les actions" />
            </ActionMenu>
          </div>
        </div>
        <UAlert v-if="kept && !kept.has(personId)" class="mt-4" color="neutral" variant="subtle" icon="i-lucide-list-filter" description="Cette personne est hors du filtre « Ancêtres directs ». Sa fiche reste consultable." />
      </header>
      <PersonSheet ref="sheet" :tree="tree" :person-id="personId" has-tabs />
      <UModal v-if="mayModify" v-model:open="isMerging" title="Fusionner avec une autre fiche" description="Choisis la fiche qui parle de la même personne. Tu les compares avant de confirmer.">
        <template #body><PersonPicker :tree-id="treeId" :except="personId" @choose="compare" /></template>
      </UModal>
      <UModal v-if="others.length > 0" v-model:open="isLinking" title="Relier à un autre arbre" description="Choisis la fiche qui parle de la même personne. Tu les compares avant de confirmer.">
        <template #body><OtherTreePicker :person="person" :others="others" @choose="compareAcross" /></template>
      </UModal>
      <DeletePerson v-if="mayModify" v-model:open="isDeleting" :tree="tree" :person-id="personId" :is-root="isRoot" />
    </template>
    <div v-else-if="tree || !summary.import" class="py-8 text-center">
      <h1 class="text-2xl font-semibold text-highlighted">Cette personne n’est pas dans l’arbre</h1>
      <p class="mt-2 text-muted">Sa fiche a pu être supprimée, ou disparaître avec un nouvel import.</p>
    </div>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">Chargement de l’arbre…</p>
  </UContainer>
</template>
