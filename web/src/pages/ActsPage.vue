<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { searchKey } from '../../../core/text/text.ts'
import { canModify, canPropose, seesActs } from '../../../core/sharing/sharing.ts'
import { blankAct } from '../../../core/edit/acts.ts'
import type { EditAnswer } from '../../../core/tree/trees.ts'
import { useActs } from '../data/acts.ts'
import { api, mediaUrl } from '../api.ts'
import ContributionEditor from '../components/proposals/ContributionEditor.vue'
import MissingTree from '../components/research/MissingTree.vue'
import type { ContributionTarget } from '../data/editing.ts'
import { shrinkAct, UnreadableImage } from '../ui/photo-image.ts'
import { useTreeData } from '../data/tree-data.ts'
import { formatNumber, messageOf, plural, summaryOf, useTrees } from '../data/trees.ts'

const { put } = useTrees()
const route = useRoute()
const toast = useToast()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const maySee = computed(() => summary.value !== undefined && seesActs(summary.value.access))
const mayModify = computed(() => summary.value !== undefined && canModify(summary.value.access))
const mayPropose = computed(() => summary.value !== undefined && canPropose(summary.value.access))
const { tree } = useTreeData(() => treeId)
const contribution = ref<ContributionTarget>()
const suggest = () => (contribution.value = { kind: 'new', title: 'Proposer une source', content: { kind: 'act', act: null, fields: blankAct() } })
const { list, error, retry } = useActs(() => treeId, () => maySee.value)

type Filter = 'all' | 'waiting' | 'untranscribed'
const filter = ref<Filter>('all')
const search = ref('')
const PAGE = 60
const limit = ref(PAGE)
watch([filter, search], () => {
  limit.value = PAGE
})
/** Les derniers ajoutés d'abord. */
const acts = computed(() => (list.value?.acts ?? []).toReversed())
const TESTS = { all: () => true, waiting: ({ citedBy }: { citedBy: number }) => citedBy === 0, untranscribed: ({ hasText }: { hasText: boolean }) => !hasText }
const filters = computed(() => ([['all', 'Tous'], ['waiting', 'À rattacher'], ['untranscribed', 'Sans transcription']] as const).map(([value, label]) => ({ value, label, count: acts.value.filter(TESTS[value]).length })))
const found = computed(() => {
  const words = searchKey(search.value).split(' ').filter(Boolean)
  return acts.value.filter((one) => TESTS[filter.value](one) && words.every((word) => searchKey(`${one.title} ${one.repository} ${one.callNumber}`).includes(word)))
})

// Dépôt de plusieurs images : un acte par image, à compléter plus tard.
const input = useTemplateRef('input')
const progress = ref<{ done: number; total: number }>()
const problems = ref<string[]>([])
async function deposit(event: Event) {
  const field = event.target as HTMLInputElement
  const files = [...(field.files ?? [])]
  field.value = ''
  const version = summary.value?.version
  if (files.length === 0 || !version || progress.value) return
  problems.value = []
  progress.value = { done: 0, total: files.length }
  let answer: EditAnswer | undefined
  let added = 0
  // L'une après l'autre : une photo de téléphone prend beaucoup de mémoire une fois ouverte.
  for (const file of files) {
    try {
      answer = await api.saveAct(treeId, version, { kind: 'deposit', title: file.name.replace(/\.[^.]+$/, '') }, [await shrinkAct(file)])
      added++
    } catch (cause) {
      problems.value.push(cause instanceof UnreadableImage ? cause.message : `${file.name} : ${messageOf(cause)}`)
    }
    progress.value = { done: progress.value.done + 1, total: files.length }
  }
  progress.value = undefined
  // L'arbre n'est relu qu'une fois, à la fin.
  if (answer) put(answer.tree)
  if (added > 0) {
    filter.value = 'waiting'
    toast.add({ title: `${plural(added, 'image déposée', 'images déposées')}, à rattacher quand tu veux`, icon: 'i-lucide-check', color: 'success' })
  }
}
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Actes et sources</h1>
        <p class="mt-1 max-w-prose text-muted">Les actes de l’arbre, leurs images et leurs transcriptions.</p>
      </div>
      <UButton v-if="mayPropose" color="neutral" variant="subtle" icon="i-lucide-file-plus-2" @click="suggest">Proposer une source</UButton>
      <div v-if="mayModify" class="flex flex-wrap gap-2">
        <UButton icon="i-lucide-file-plus-2" :to="{ name: 'act-entry', params: { treeId } }">Saisir un acte</UButton>
        <UButton color="neutral" variant="subtle" icon="i-lucide-images" :loading="progress !== undefined" @click="input?.click()">Déposer des images</UButton>
        <input ref="input" type="file" accept="image/*" multiple class="hidden" aria-label="Images d’actes à déposer" @change="deposit">
      </div>
    </div>
    <div v-if="progress" role="status" class="space-y-2">
      <p class="text-default">Envoi des images : {{ progress.done }} sur {{ progress.total }}. Garde cette page ouverte.</p>
      <UProgress :model-value="progress.done" :max="progress.total" />
    </div>
    <UAlert v-for="problem in problems" :key="problem" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />

    <p v-if="!maySee">{{ summary?.access.branch ? 'Les actes entiers ne sont pas montrés quand une seule branche est partagée.' : 'Les actes ne sont pas montrés quand les personnes vivantes sont masquées.' }}</p>
    <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: retry }]" />
    <p v-else-if="!list" class="appear-late text-muted" role="status">Chargement des actes…</p>
    <div v-else-if="acts.length === 0" class="rounded-xl bg-default p-8 text-center ring ring-default">
      <h2 class="text-lg font-semibold text-highlighted">Aucun acte pour l’instant</h2>
      <p v-if="mayModify" class="mt-1 text-muted">Saisis un acte, ou dépose toutes tes images d’un coup pour les rattacher plus tard.</p>
    </div>
    <template v-else>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex flex-wrap gap-2" role="group" aria-label="Actes affichés">
          <UButton v-for="one in filters" :key="one.value" :color="filter === one.value ? 'primary' : 'neutral'" :variant="filter === one.value ? 'subtle' : 'outline'" :aria-pressed="filter === one.value" @click="filter = one.value">
            {{ one.label }} <span class="tabular-nums opacity-70">{{ formatNumber(one.count) }}</span>
          </UButton>
        </div>
        <UInput v-model="search" class="w-full sm:ml-auto sm:w-72" icon="i-lucide-search" aria-label="Chercher un acte" placeholder="Titre, dépôt ou cote" autocomplete="off" />
      </div>
      <p v-if="found.length === 0" class="text-muted">Aucun acte ici.</p>
      <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="act in found.slice(0, limit)" :key="act.id">
          <RouterLink :to="{ name: 'act', params: { treeId, actId: act.id } }" class="flex h-full gap-4 rounded-xl bg-default p-3 ring ring-default hover:ring-primary focus-visible:outline-2 focus-visible:outline-primary">
            <img v-if="act.image" :src="mediaUrl(treeId, act.image)" alt="" loading="lazy" decoding="async" class="size-20 shrink-0 rounded-md bg-elevated object-cover object-top">
            <span v-else class="flex size-20 shrink-0 items-center justify-center rounded-md bg-elevated"><UIcon name="i-lucide-file-text" class="size-7 text-dimmed" /></span>
            <span class="min-w-0 space-y-1">
              <span class="line-clamp-2 font-medium break-words text-highlighted">{{ act.title }}</span>
              <span v-if="act.repository || act.callNumber" class="block truncate text-sm text-muted">{{ [act.repository, act.callNumber].filter(Boolean).join(', ') }}</span>
              <UBadge v-if="act.citedBy === 0" size="sm" variant="subtle" color="warning">À rattacher</UBadge>
              <span v-else class="block text-sm text-muted">{{ plural(act.citedBy, 'fiche') }}</span>
            </span>
          </RouterLink>
        </li>
      </ul>
      <div v-if="found.length > limit" class="text-center"><UButton color="neutral" variant="subtle" @click="limit += PAGE">Afficher la suite</UButton></div>
    </template>
    <ContributionEditor v-if="mayPropose && tree" v-model:target="contribution" :tree="tree" />
  </UContainer>
</template>
