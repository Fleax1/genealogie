<script lang="ts">
import type { CitationInput, EditableRecord } from '../../../core/edit.ts'

export interface CitationsTarget {
  record: EditableRecord
  /** Rang de l'événement, null pour la fiche entière. */
  at: number | null
  citations: CitationInput[]
  label: string
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { searchKey } from '../../../core/text.ts'
import { useActs } from '../acts.ts'
import { useEditing } from '../editing.ts'
import type { LoadedTree } from '../tree-data.ts'
import { messageOf } from '../trees.ts'
import QualitySelect from './QualitySelect.vue'

/** Actes qui appuient une information, avec le niveau de confiance de chacun. */
const props = defineProps<{ tree: LoadedTree; personId: number }>()
const target = defineModel<CitationsTarget | undefined>('target', { required: true })
const { save } = useEditing(() => props.tree.treeId)
const { list, error: listError } = useActs(() => props.tree.treeId, () => target.value !== undefined)

const shown = ref<CitationsTarget>()
const citations = ref<CitationInput[]>([])
const search = ref('')
const error = ref('')
const isSaving = ref(false)
let initial = ''
watch(target, (next) => {
  if (!next) return
  shown.value = next
  citations.value = next.citations.map((one) => ({ ...one }))
  search.value = error.value = ''
  initial = JSON.stringify(citations.value)
})
const isDirty = computed(() => JSON.stringify(citations.value) !== initial)
const titles = computed(() => new Map(list.value?.acts.map(({ xref, title }) => [xref, title])))
const MAX_RESULTS = 6
const found = computed(() => {
  const words = searchKey(search.value).split(' ').filter(Boolean)
  const used = new Set(citations.value.map(({ source }) => source))
  const free = (list.value?.acts ?? []).filter(({ xref }) => !used.has(xref))
  // Les derniers ajoutés d'abord : ce sont souvent ceux que l'on cherche.
  return free.filter(({ title, callNumber, repository }) => words.every((word) => searchKey(`${title} ${callNumber} ${repository}`).includes(word))).toReversed().slice(0, MAX_RESULTS)
})
const add = (source: string) => {
  citations.value.push({ at: null, source, page: '', quality: '3' })
  search.value = ''
}

async function send() {
  const one = shown.value
  if (!one || isSaving.value) return
  isSaving.value = true
  error.value = ''
  try {
    await save(one.record, { kind: 'citations', at: one.at, citations: citations.value })
    target.value = undefined
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <UModal :open="target !== undefined" :title="shown?.at === null ? 'Sources de cette personne' : `Sources : ${shown?.label ?? ''}`" :dismissible="!isDirty" @update:open="!$event && (target = undefined)">
    <template #body>
      <form id="citations-form" class="space-y-6" @submit.prevent="send">
        <ul v-if="citations.length > 0" class="space-y-4">
          <li v-for="(citation, rank) in citations" :key="`${citation.at}.${citation.source}`" class="space-y-3 rounded-lg p-4 ring ring-default">
            <div class="flex items-start justify-between gap-2">
              <p class="min-w-0 font-medium break-words text-highlighted">{{ titles.get(citation.source) ?? 'Source' }}</p>
              <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-x" :aria-label="`Ne plus citer ${titles.get(citation.source) ?? 'cette source'}`" title="Ne plus citer" @click="citations.splice(rank, 1)" />
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <QualitySelect v-model="citation.quality" />
              <UFormField label="Page ou vue" hint="Facultatif"><UInput v-model="citation.page" size="lg" class="w-full" autocomplete="off" /></UFormField>
            </div>
          </li>
        </ul>
        <p v-else class="text-muted">Aucun acte cité ici.</p>

        <div class="space-y-3">
          <UInput v-model="search" icon="i-lucide-search" size="lg" class="w-full" aria-label="Chercher un acte" placeholder="Chercher un acte à citer" autocomplete="off" @keydown.enter.prevent="found[0] && add(found[0].xref)" />
          <UAlert v-if="listError" color="error" variant="subtle" :description="listError" />
          <ul v-else-if="found.length > 0" class="divide-y divide-default rounded-lg ring ring-default">
            <li v-for="act in found" :key="act.id">
              <button type="button" class="flex w-full cursor-pointer items-baseline justify-between gap-4 px-4 py-2.5 text-left hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none" @click="add(act.xref)">
                <span class="min-w-0 flex-1 break-words text-default">{{ act.title }}</span><span class="shrink-0 text-sm font-medium text-primary">Citer</span>
              </button>
            </li>
          </ul>
          <p v-else-if="list" class="text-sm text-muted">{{ search ? 'Aucun acte ne correspond.' : 'Aucun autre acte dans cet arbre.' }}</p>
          <UButton color="neutral" variant="ghost" class="-ml-2.5" icon="i-lucide-file-plus-2" :to="{ name: 'act-entry', params: { treeId: tree.treeId }, query: { personne: personId } }">Saisir un nouvel acte</UButton>
        </div>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
        <UButton type="submit" form="citations-form" :loading="isSaving">Enregistrer</UButton>
      </div>
    </template>
  </UModal>
</template>
