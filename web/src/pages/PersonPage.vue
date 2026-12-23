<script setup lang="ts">
import { computed, ref, useTemplateRef, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/ancestors.ts'
import { APP_NAME } from '../../../core/app.ts'
import { hasChildren } from '../../../core/compact.ts'
import { lifePath } from '../../../core/map-events.ts'
import { orderPair, pairOf } from '../../../core/duplicates.ts'
import { displayName } from '../../../core/names.ts'
import { canEdit, canModify, canPropose, isOwner } from '../../../core/sharing.ts'
import DeletePerson from '../components/DeletePerson.vue'
import MissingTree from '../components/MissingTree.vue'
import OtherTreePicker from '../components/OtherTreePicker.vue'
import PersonDisc from '../components/PersonDisc.vue'
import PersonPicker from '../components/PersonPicker.vue'
import PersonSheet from '../components/PersonSheet.vue'
import RootLink from '../components/RootLink.vue'
import { UNCERTAIN_FILIATION, useAncestorFilter } from '../ancestor-filter.ts'
import { useRoot } from '../root.ts'
import { matchKey, useLinks } from '../same-person.ts'
import { useTreeData } from '../tree-data.ts'
import { useTrees } from '../trees.ts'

const { trees } = useTrees()
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
/** Garde la dernière fiche pendant que la page change. */
const personId = computed<number>((previous) => (route.name === 'person' ? Number(route.params.personId) : (previous ?? 0)))
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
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

/** Écran d'où l'on vient, quand c'est une autre fiche ou la liste de cet arbre. */
const previous = computed(() => {
  // Relu à chaque changement d'adresse : l'historique du navigateur n'est pas réactif.
  const back: unknown = route.fullPath && window.history.state?.back
  if (typeof back !== 'string') return undefined
  const { name, params } = router.resolve(back)
  if (name === 'same-person') return 'Retour à la comparaison'
  if (Number(params.treeId) !== treeId) {
    // Une fiche reliée à celle-ci, dans un autre arbre.
    const from = name === 'person' ? trees.value.find(({ id }) => id === Number(params.treeId)) : undefined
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
  <UContainer v-else as="main" class="flex-1 space-y-8 py-8 sm:py-10">
    <UButton v-if="previous" color="neutral" variant="subtle" icon="i-lucide-arrow-left" @click="router.back()">{{ previous }}</UButton>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="tree && person">
      <header>
        <div class="flex items-center gap-4 sm:gap-5">
          <svg class="size-20 shrink-0 sm:size-24" viewBox="0 0 56 56" aria-hidden="true"><PersonDisc :person="person" :sex="person.sex" :cx="28" :cy="28" :r="28" /></svg>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 class="min-w-0 text-3xl font-semibold tracking-tight text-balance break-words text-highlighted sm:text-4xl">{{ displayName(person) }}</h1>
              <UBadge v-if="isRoot" variant="subtle">Individu racine</UBadge>
            </div>
            <p v-if="person.life" class="mt-1 text-lg text-muted tabular-nums">{{ person.life }}</p>
            <p v-if="sosa" class="mt-1 font-medium text-primary tabular-nums">{{ sosa }}</p>
            <p v-if="ancestors?.uncertain.has(personId)" class="mt-1 text-sm text-muted">{{ UNCERTAIN_FILIATION }}</p>
            <RootLink v-if="summary.root && !isRoot" :tree="tree" :person-id="personId" :root-id="summary.root.id" />
          </div>
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <UButton icon="i-lucide-users-round" :to="{ name: 'family', params: { treeId, personId } }">Voir sa famille en arbre</UButton>
          <UButton v-if="hasChildren(tree, personId)" color="neutral" variant="subtle" icon="i-lucide-list-tree" :to="{ name: 'descent', params: { treeId, personId } }">Voir sa descendance</UButton>
          <UButton color="neutral" variant="subtle" icon="i-lucide-waypoints" :to="{ name: 'link', params: { treeId, personId } }">Lien avec…</UButton>
          <UButton v-if="hasPlaces" color="neutral" variant="subtle" icon="i-lucide-map" :to="{ name: 'map', params: { treeId }, query: { personne: personId } }">Voir sur la carte</UButton>
          <UButton v-if="summary.access.canDownload && !person.isHidden" color="neutral" variant="subtle" icon="i-lucide-printer" :to="{ name: 'print', params: { treeId }, query: { document: 'fiche', personne: personId } }">Imprimer</UButton>
          <UButton v-if="mayPropose" color="neutral" variant="subtle" icon="i-lucide-pencil" @click="sheet?.editIdentity()">Proposer un nom</UButton>
          <UButton v-if="mayModify" color="neutral" variant="subtle" icon="i-lucide-pencil" @click="sheet?.editIdentity()">Modifier le nom</UButton>
          <UButton v-if="mayModify" color="neutral" variant="subtle" icon="i-lucide-image-plus" @click="sheet?.addPhoto()">Ajouter une photo</UButton>
          <UButton v-if="mayModify" color="neutral" variant="subtle" icon="i-lucide-file-plus-2" :to="{ name: 'act-entry', params: { treeId }, query: { personne: personId } }">Saisir un acte</UButton>
          <UButton v-if="isOwner(summary.access)" color="neutral" variant="subtle" icon="i-lucide-puzzle" :to="{ name: 'cases', params: { treeId }, query: { personne: personId } }">Énigme</UButton>
          <UButton v-if="mayModify" color="neutral" variant="subtle" icon="i-lucide-history" :to="{ name: 'history', params: { treeId }, query: { personne: personId } }">Historique</UButton>
          <UButton v-if="!isRoot && !person.isHidden && canEdit(summary.access)" color="neutral" variant="subtle" icon="i-lucide-flag" @click="chooseRoot({ id: personId })">Définir comme racine</UButton>
          <UButton v-if="mayModify && tree.people.length > 1 && !person.isHidden" color="neutral" variant="subtle" icon="i-lucide-merge" @click="isMerging = true">Fusionner avec…</UButton>
          <UButton v-if="others.length > 0 && !person.isHidden" color="neutral" variant="subtle" icon="i-lucide-link-2" @click="isLinking = true">Relier à un autre arbre…</UButton>
          <UButton v-if="mayCopy" color="neutral" variant="subtle" icon="i-lucide-copy-plus" :to="{ name: 'copy', params: { treeId, personId } }">Copier vers un autre arbre…</UButton>
          <UButton v-if="mayModify" color="error" variant="ghost" icon="i-lucide-trash-2" @click="isDeleting = true">Supprimer la fiche</UButton>
        </div>
        <UAlert v-if="kept && !kept.has(personId)" class="mt-4" color="neutral" variant="subtle" icon="i-lucide-list-filter" description="Cette personne est hors du filtre « Ancêtres directs ». Sa fiche reste consultable." />
      </header>
      <PersonSheet ref="sheet" :tree="tree" :person-id="personId" />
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
