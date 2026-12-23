<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ActSummary } from '../../../../core/edit/acts.ts'
import { searchKey } from '../../../../core/text/text.ts'
import { useActs } from '../../data/acts.ts'

/** Cherche un acte de l'arbre à citer. */
const props = defineProps<{ treeId: number; /** Actes déjà cités, par identifiant. */ except?: readonly string[] }>()
const emit = defineEmits<{ pick: [act: ActSummary] }>()
const { list, error } = useActs(() => props.treeId)

const MAX_RESULTS = 6
const search = ref('')
const found = computed(() => {
  const words = searchKey(search.value).split(' ').filter(Boolean)
  const free = (list.value?.acts ?? []).filter(({ xref }) => !props.except?.includes(xref))
  // Les derniers ajoutés d'abord : ce sont souvent ceux que l'on cherche.
  return free.filter(({ title, callNumber, repository }) => words.every((word) => searchKey(`${title} ${callNumber} ${repository}`).includes(word))).toReversed().slice(0, MAX_RESULTS)
})
function pick(act: ActSummary) {
  emit('pick', act)
  search.value = ''
}
</script>

<template>
  <div class="space-y-3">
    <UInput v-model="search" icon="i-lucide-search" size="lg" class="w-full" aria-label="Chercher un acte" placeholder="Chercher un acte à citer" autocomplete="off" @keydown.enter.prevent="found[0] && pick(found[0])" />
    <UAlert v-if="error" color="error" variant="subtle" :description="error" />
    <ul v-else-if="found.length > 0" class="divide-y divide-default rounded-lg bg-default ring ring-default">
      <li v-for="act in found" :key="act.id">
        <button type="button" class="flex w-full cursor-pointer items-baseline justify-between gap-4 px-4 py-2.5 text-left hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none" @click="pick(act)">
          <span class="min-w-0 flex-1 break-words text-default">{{ act.title }}</span><span class="shrink-0 text-sm font-medium text-primary">Citer</span>
        </button>
      </li>
    </ul>
    <p v-else-if="list" class="text-sm text-muted">{{ search ? 'Aucun acte ne correspond.' : 'Aucun autre acte dans cet arbre.' }}</p>
  </div>
</template>
