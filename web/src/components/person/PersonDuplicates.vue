<script setup lang="ts">
import { computed } from 'vue'
import { concernsPair } from '../../../../core/merge/duplicates.ts'
import { displayName } from '../../../../core/text/names.ts'
import { useDuplicates } from '../../data/duplicates.ts'
import type { LoadedTree } from '../../data/tree-data.ts'

/** Autres fiches qui parlent peut-être de la même personne. Chacune s'ouvre dans l'écran des doublons. */
const props = defineProps<{ tree: LoadedTree; personId: number }>()
const { all } = useDuplicates(() => props.tree.treeId)
const pairs = computed(() => all.value?.open.filter((one) => concernsPair(one, (id) => id === props.personId)) ?? [])
const otherOf = ([a, b]: readonly [number, number]) => props.tree.personOf.get(a === props.personId ? b : a)
</script>

<template>
  <section v-if="pairs.length > 0" aria-label="Doublon possible">
    <h3 class="mb-3 text-lg font-semibold text-highlighted">En double ?</h3>
    <ul class="flex flex-wrap gap-2">
      <li v-for="pair in pairs" :key="pair.key" class="max-w-full">
        <UButton color="neutral" variant="outline" icon="i-lucide-merge" class="max-w-full" :to="{ name: 'duplicates', params: { treeId: tree.treeId }, query: { paire: pair.key } }">
          <span class="min-w-0 truncate">Comparer avec {{ displayName(otherOf(pair.personIds)) }}{{ ' ' }}<span class="font-normal text-muted tabular-nums">{{ otherOf(pair.personIds)?.life }}</span></span>
        </UButton>
      </li>
    </ul>
  </section>
</template>
