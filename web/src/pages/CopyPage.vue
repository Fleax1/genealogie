<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { branchToCopy, type CopyInput, type CopyKind, type CopyPreview } from '../../../core/merge/copy-people.ts'
import { displayName } from '../../../core/text/names.ts'
import { isOwner } from '../../../core/sharing/sharing.ts'
import type { PeopleList } from '../../../core/statistics/stat-source.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { api, ApiError } from '../api.ts'
import MissingTree from '../components/research/MissingTree.vue'
import PeopleSlideover from '../components/person/PeopleSlideover.vue'
import PersonLink from '../components/person/PersonLink.vue'
import TreeDot from '../components/tree/TreeDot.vue'
import { useCopyMatches } from '../data/copy-matches.ts'
import { copyText } from '../ui/copy-text.ts'
import { useEditing } from '../data/editing.ts'
import { useLinks } from '../data/same-person.ts'
import { pinTree, useTreeData } from '../data/tree-data.ts'
import { formatSize, messageOf, plural, summaryOf, useTrees } from '../data/trees.ts'

/** Copier une fiche ou une branche dans un autre arbre : choisir, reconnaître qui y est déjà, voir ce qui sera copié, confirmer. */
const { trees, refresh } = useTrees()
const route = useRoute()
const router = useRouter()
const [treeId, personId] = [Number(route.params.treeId), Number(route.params.personId)]
const summary = computed(() => summaryOf(treeId))
const owns = computed(() => summary.value !== undefined && isOwner(summary.value.access))
pinTree(treeId)
const { tree } = useTreeData(() => treeId)
const person = computed(() => tree.value?.personOf.get(personId))
const { ancestors } = useAncestorFilter(() => treeId)

const others = computed(() => trees.value.filter((one) => one.id !== treeId && isOwner(one.access)))
const picked = ref<number>()
const otherId = computed(() => picked.value ?? (others.value.length === 1 ? others.value[0]!.id : undefined))
const other = computed(() => others.value.find(({ id }) => id === otherId.value))
const { tree: otherTree, error: otherError, reload } = useTreeData(() => otherId.value)
const isBlank = computed(() => other.value !== undefined && !other.value.import)
const targets = computed(() => others.value.map((one) => ({
  value: one.id, label: one.name, description: one.job && one.job.state !== 'failed' ? 'Un import y est en cours.' : one.import ? plural(one.import.individuals, 'personne') : 'Encore vide',
  disabled: one.job !== null && one.job.state !== 'failed',
})))

const kind = ref<CopyKind>('person')
const KINDS: { value: CopyKind; label: string }[] = [
  { value: 'person', label: 'Cette personne seule' },
  { value: 'ancestors', label: 'Avec ses ancêtres' },
  { value: 'descendants', label: 'Avec ses descendants et leurs conjoints' },
  { value: 'both', label: 'Avec ses ancêtres et ses descendants' },
]
const peopleOf = (one: CopyKind) => (tree.value && branchToCopy(tree.value, { kind: one, personId })) ?? []
const kinds = computed(() => KINDS.map((one) => ({ ...one, ...(one.value !== 'person' && { description: plural(peopleOf(one.value).length, 'personne') }) })))
const chosen = computed(() => new Set(peopleOf(kind.value)))

const { links, error: linksError, retry } = useLinks(() => treeId)
const { found, isComparing, same, left, present, answer, forget } = useCopyMatches(() => tree.value, () => (isBlank.value ? undefined : otherTree.value), () => links.value, () => chosen.value)
watch(otherId, forget)
const isReady = computed(() => tree.value !== undefined && other.value !== undefined && links.value !== undefined && (isBlank.value || otherTree.value?.version === other.value.version) && !isComparing.value && left.value === 0)

const input = computed((): CopyInput | undefined => (isReady.value
  ? { otherTreeId: otherId.value!, choice: { kind: kind.value, personId }, same: same.value, version: tree.value!.version, otherVersion: isBlank.value ? '' : otherTree.value!.version }
  : undefined))
const preview = shallowRef<CopyPreview>()
const problem = ref('')
const isSaving = ref(false)
let latest = 0
watch(() => JSON.stringify(input.value), async () => {
  const request = ++latest
  preview.value = undefined
  if (!input.value || isSaving.value) return
  problem.value = ''
  try {
    const next = await api.previewCopy(treeId, input.value)
    if (request === latest) preview.value = next
  } catch (cause) {
    if (request !== latest) return
    problem.value = messageOf(cause)
    if (cause instanceof ApiError && cause.status === 409) await refresh()
  }
}, { immediate: true })

const list = computed((): PeopleList | undefined => (preview.value
  ? {
      title: 'Personnes à copier', noun: 'personne', entries: [...chosen.value].filter((id) => !present.value.has(id)).map((id) => ({ ids: [id] })),
    }
  : undefined))
const isListing = ref(false)
const notes = computed(() => {
  if (!preview.value) return []
  const { counts, apart, missing, unsupported } = preview.value
  const already = preview.value.present
  return [
    ...(already > 0 ? [`${plural(already, 'personne')} déjà dans «\u00a0${other.value!.name}\u00a0» : ${already > 1 ? 'leurs fiches gardent leurs' : 'sa fiche garde ses'} informations, et la copie s’y rattache.`] : []),
    ...(counts.reused > 0 ? [`${plural(counts.reused, 'source ou document', 'sources ou documents')} déjà là : la copie les cite sans les ajouter une seconde fois.`] : []),
    ...apart.map((name) => `${name} a déjà d’autres parents dans cet arbre : ils restent, et ceux de la copie n’y sont pas rattachés.`),
    ...(missing > 0 ? [`${plural(missing, 'image dont le fichier manque', 'images dont le fichier manque')} déjà ici : seule la mention est copiée.`] : []),
    ...(unsupported > 0 ? [`${plural(unsupported, 'fichier')} dans un format que l’appli ne copie pas : seule la mention est copiée.`] : []),
  ]
})

const { copyFrom } = useEditing(() => otherId.value!)
async function confirm() {
  if (!input.value || !preview.value || isSaving.value) return
  isSaving.value = true
  problem.value = ''
  const [target, { people }] = [other.value!, preview.value.counts]
  try {
    const answered = await copyFrom(treeId, input.value, `${plural(people, 'personne copiée', 'personnes copiées')} dans «\u00a0${target.name}\u00a0»`)
    await router.replace({ name: 'person', params: { treeId: target.id, personId: answered.personId ?? 0 } })
  } catch (cause) {
    problem.value = messageOf(cause)
    if (cause instanceof ApiError && cause.status === 409) await refresh()
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 py-8 sm:py-10">
    <div class="mx-auto max-w-2xl space-y-8">
      <div>
        <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'person', params: { treeId, personId } }">Retour à la fiche</UButton>
        <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted sm:text-3xl">Copier {{ person ? displayName(person) : 'une fiche' }} vers un autre arbre</h1>
        <p class="mt-2 text-muted">Les sources et les images suivent. L’arbre «&nbsp;{{ summary.name }}&nbsp;» ne change pas, et chaque copie reste reliée à sa fiche d’ici.</p>
      </div>

      <p v-if="!owns" class="text-default">Seul le propriétaire d’un arbre peut en copier des fiches.</p>
      <p v-else-if="tree && !person" class="text-default">Cette personne n’est plus dans l’arbre.</p>
      <div v-else-if="others.length === 0" class="rounded-xl bg-default p-6 text-center ring ring-default">
        <p class="font-semibold text-highlighted">Il te faut un second arbre</p>
        <p class="mt-1 text-muted">Crée-le depuis l’accueil. Il peut rester vide : la copie le remplira.</p>
        <UButton class="mt-4" color="neutral" variant="subtle" :to="{ name: 'home' }">Voir mes arbres</UButton>
      </div>
      <template v-else-if="person">
        <URadioGroup :model-value="otherId" legend="Vers quel arbre ?" :items="targets" variant="card" size="lg" :ui="{ legend: 'text-lg font-semibold text-highlighted mb-2' }" @update:model-value="picked = Number($event)" />
        <URadioGroup v-model="kind" legend="Qui ?" :items="kinds" variant="card" size="lg" :ui="{ legend: 'text-lg font-semibold text-highlighted mb-2' }" />

        <UAlert v-if="otherError || linksError" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="otherError || linksError" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void (otherError ? reload() : retry()) }]" />
        <section v-if="other && otherTree && found.length > 0" aria-labelledby="known-title">
          <h2 id="known-title" class="text-lg font-semibold text-highlighted">Déjà dans «&nbsp;{{ other.name }}&nbsp;» ?</h2>
          <p class="text-sm text-muted">Une même personne n’est pas copiée : sa fiche là-bas reste, et les autres s’y rattachent.</p>
          <ul class="mt-3 divide-y divide-default rounded-xl bg-default ring ring-default">
            <li v-for="match in found" :key="match.key" class="space-y-3 p-4" :aria-label="displayName(tree!.personOf.get(match.personId))">
              <div class="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                <p v-for="[from, id, label] in ([[tree!, match.personId, summary], [otherTree, match.otherId, other]] as const)" :key="id" class="min-w-0">
                  <span class="flex items-center gap-1.5 text-sm text-muted"><TreeDot :color="label.color" /><span class="truncate">{{ label.name }}</span></span>
                  <PersonLink :tree="from" :person-id="id" /> <span class="text-sm text-muted tabular-nums">{{ from.personOf.get(id)?.life }}</span>
                </p>
              </div>
              <p class="text-sm text-muted">{{ [...match.reasons, ...match.gaps].join(' · ') }}<template v-if="!match.isChosen">{{ match.reasons.length + match.gaps.length > 0 ? '. ' : '' }}Hors de la copie, qui lui sera rattachée.</template></p>
              <div class="flex flex-wrap gap-2" role="group" aria-label="Est-ce la même personne ?">
                <UButton :color="match.isSame ? 'primary' : 'neutral'" :variant="match.isSame ? 'solid' : 'subtle'" :aria-pressed="match.isSame === true" icon="i-lucide-link-2" @click="answer(match.key, true)">Même personne</UButton>
                <UButton :color="match.isSame === false ? 'primary' : 'neutral'" :variant="match.isSame === false ? 'solid' : 'subtle'" :aria-pressed="match.isSame === false" icon="i-lucide-users-round" @click="answer(match.key, false)">Deux personnes</UButton>
              </div>
            </li>
          </ul>
        </section>

        <UAlert v-if="problem" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
        <section v-if="preview && other" class="space-y-4 rounded-xl bg-default p-5 ring ring-default" aria-live="polite" data-testid="preview">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0 flex-1 basis-60">
              <h2 class="font-semibold break-words text-highlighted">À copier dans «&nbsp;{{ other.name }}&nbsp;»</h2>
              <p class="text-default">{{ copyText(preview.counts) }}<template v-if="preview.size > 0"> ({{ formatSize(preview.size) }})</template></p>
            </div>
            <UButton color="neutral" variant="subtle" @click="isListing = true">Voir les personnes</UButton>
          </div>
          <ul v-if="notes.length > 0" class="space-y-1.5 text-sm text-default"><li v-for="note in notes" :key="note">{{ note }}</li></ul>
          <UButton size="xl" block icon="i-lucide-copy-plus" :loading="isSaving" @click="confirm">Copier {{ plural(preview.counts.people, 'personne') }}</UButton>
          <p class="text-sm text-muted">Tu pourras tout annuler d’un coup, depuis l’historique de «&nbsp;{{ other.name }}&nbsp;», tant que ces fiches n’y ont pas été modifiées.</p>
        </section>
        <p v-else-if="left > 0 && !isComparing" class="text-default" role="status">{{ plural(left, 'réponse manque', 'réponses manquent') }} ci-dessus avant de voir ce qui sera copié.</p>
        <p v-else-if="other && !problem" class="appear-late text-muted" role="status">Comparaison des deux arbres…</p>
      </template>
      <PeopleSlideover v-if="tree" v-model:open="isListing" :tree="tree" :list="list" :sosa-of="(id) => ancestors?.numbers.get(id)" />
    </div>
  </UContainer>
</template>
