<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { displayName } from '../../../../core/text/names.ts'
import { searchPeople } from '../../../../core/tree/search.ts'
import type { GlobalSearchResults, TreeSummary } from '../../../../core/tree/trees.ts'
import { api } from '../../api.ts'
import { useAncestorFilter } from '../../data/ancestor-filter.ts'
import { useTreeData } from '../../data/tree-data.ts'
import { formatNumber, messageOf, plural, summaryOf, useTrees } from '../../data/trees.ts'
import TreeDot from '../tree/TreeDot.vue'

const props = defineProps<{ active: TreeSummary | undefined }>()
const open = defineModel<boolean>('open', { required: true })

const RESULT_LIMIT = 30
/** Attente avant d'interroger le serveur, pour ne pas le faire à chaque lettre. */
const SERVER_DELAY = 120

const router = useRouter()
const { trees } = useTrees()
const query = ref('')
const wantsAll = ref(false)
const selected = ref(0)
const list = useTemplateRef('list')

const filled = computed(() => trees.value.filter((tree) => tree.import))
/** Sans arbre actif rempli, il ne reste que la recherche dans tous les arbres. */
const canSearchActive = computed(() => Boolean(props.active?.import))
const isAll = computed(() => wantsAll.value || !canSearchActive.value)
const isTyped = computed(() => query.value.trim() !== '')

// L'arbre actif n'est chargé qu'à l'ouverture de la recherche ou par son propre écran.
const { tree, error: treeError } = useTreeData(() => (open.value && canSearchActive.value ? props.active?.id : undefined))

// Le filtre ne vaut que pour l'arbre actif : chaque arbre a sa propre racine.
const { isKept } = useAncestorFilter(() => (open.value && canSearchActive.value ? props.active?.id : undefined))

const local = computed((): GlobalSearchResults | undefined => {
  if (!tree.value || isAll.value || !isTyped.value) return undefined
  const { treeId } = tree.value
  const { results, total } = searchPeople(tree.value.searchIndex(), query.value, RESULT_LIMIT, isKept.value)
  return {
    total,
    results: results.map(({ person, isClose }) => ({ treeId, id: person.id, name: displayName(person), life: person.life ?? '', isClose })),
  }
})

const remote = ref<GlobalSearchResults>()
const remoteError = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let latest = 0
watch([query, isAll, open], () => {
  clearTimeout(timer)
  const request = ++latest
  if (!open.value || !isAll.value || !isTyped.value) {
    remote.value = undefined
    return
  }
  timer = setTimeout(async () => {
    try {
      const found = await api.searchAllTrees(query.value)
      if (request !== latest) return
      remote.value = found
      remoteError.value = ''
    } catch (cause) {
      if (request === latest) remoteError.value = messageOf(cause)
    }
  }, SERVER_DELAY)
})

const found = computed(() => (isAll.value ? remote.value : local.value))
const results = computed(() => found.value?.results ?? [])
const error = computed(() => (isAll.value ? remoteError.value : treeError.value))

watch(results, () => {
  selected.value = 0
})
watch(open, (isOpen) => {
  if (isOpen) query.value = ''
})

async function move(step: number) {
  if (results.value.length === 0) return
  selected.value = (selected.value + step + results.value.length) % results.value.length
  await nextTick()
  list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
}
function choose(result = results.value[selected.value]) {
  if (!result) return
  open.value = false
  return router.push({ name: 'person', params: { treeId: result.treeId, personId: result.id } })
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Rechercher une personne"
    description="Écris un nom, un prénom, ou les deux."
    :ui="{ content: 'top-4 sm:top-24 translate-y-0 max-h-[calc(100dvh-2rem)] sm:max-h-[70dvh] max-w-xl', header: 'sr-only', body: 'p-0 sm:p-0 flex flex-col min-h-0 overflow-hidden' }"
    :close="false"
  >
    <template #body>
      <div class="flex items-center gap-2 border-b border-default p-3">
        <UInput
          v-model="query"
          icon="i-lucide-search"
          size="xl"
          variant="none"
          class="flex-1"
          placeholder="Prénom, nom"
          autofocus
          autocomplete="off"
          role="combobox"
          aria-label="Nom à trouver"
          aria-controls="search-results"
          :aria-expanded="results.length > 0"
          :aria-activedescendant="results.length > 0 ? `search-result-${selected}` : undefined"
          @keydown.down.prevent="move(1)"
          @keydown.up.prevent="move(-1)"
          @keydown.enter.prevent="choose()"
        />
        <UButton color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Fermer la recherche" @click="open = false" />
      </div>

      <div v-if="filled.length > 1 || !canSearchActive" class="flex items-center justify-between gap-4 border-b border-default px-4 py-2.5 text-sm">
        <p class="flex min-w-0 items-center gap-2 text-muted">
          <template v-if="isAll">Dans tous les arbres</template>
          <template v-else-if="active"><TreeDot :color="active.color" /> <span class="truncate">{{ active.name }}</span></template>
        </p>
        <USwitch v-if="canSearchActive" v-model="wantsAll" label="Tous les arbres" class="shrink-0" />
      </div>

      <UAlert v-if="error" color="error" variant="subtle" class="m-3 w-auto" :description="error" />
      <ul v-show="results.length > 0" id="search-results" ref="list" role="listbox" aria-label="Personnes trouvées" class="min-h-0 flex-1 overflow-y-auto p-2">
        <li
          v-for="(result, position) in results"
          :id="`search-result-${position}`"
          :key="`${result.treeId}.${result.id}`"
          role="option"
          :aria-selected="position === selected"
          class="flex cursor-pointer items-baseline gap-3 rounded-md px-3 py-2.5 aria-selected:bg-elevated"
          @mousemove="selected = position"
          @click="choose(result)"
        >
          <span class="min-w-0 flex-1">
            <span class="font-medium text-highlighted">{{ result.name }}</span>
            <span v-if="result.isClose" class="ml-2 text-xs text-muted">orthographe voisine</span>
            <span v-if="isAll" class="flex items-center gap-1.5 text-xs text-muted">
              <TreeDot v-if="summaryOf(result.treeId)" :color="summaryOf(result.treeId)!.color" class="size-2!" /> {{ summaryOf(result.treeId)?.name }}
            </span>
          </span>
          <span class="shrink-0 text-sm text-muted tabular-nums">{{ result.life }}</span>
        </li>
      </ul>
      <p class="px-5 py-3 text-sm text-muted" :class="results.length > 0 && 'border-t border-default'" role="status">
        <span v-if="isKept" class="mb-1 flex items-center gap-1.5 text-primary">
          <UIcon name="i-lucide-list-filter" class="size-4" /> {{ isAll ? 'Le filtre « Ancêtres directs » ne s’applique pas à tous les arbres.' : 'Parmi les ancêtres directs seulement.' }}
        </span>
        <template v-if="!isTyped">Les accents et les majuscules ne comptent pas. Une orthographe voisine est aussi trouvée.</template>
        <template v-else-if="!found">{{ error ? '' : 'Recherche…' }}</template>
        <template v-else-if="found.total === 0">Personne ne correspond à cette recherche.</template>
        <template v-else-if="found.total > results.length">Les {{ results.length }} plus proches, sur {{ formatNumber(found.total) }} personnes trouvées.</template>
        <template v-else>{{ plural(found.total, 'personne trouvée', 'personnes trouvées') }}</template>
      </p>
    </template>
  </UModal>
</template>
