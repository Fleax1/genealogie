<script setup lang="ts">
import { computed, onUnmounted, watch } from 'vue'
import type { Pair } from '../../../../core/merge/duplicates.ts'
import { stepMatches, type TreeLinks } from '../../../../core/merge/same-person.ts'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import { runInSlices } from '../../ui/idle.ts'
import type { FoundMatches } from '../../data/same-person.ts'
import { pinTree, useTreeData, type LoadedTree } from '../../data/tree-data.ts'

/** Lit un autre arbre et y cherche les personnes de celui-ci. N'affiche qu'une panne : la liste ne doit pas paraître complète sans lui. */
const props = defineProps<{ tree: LoadedTree; summary: TreeSummary; links: TreeLinks }>()
const emit = defineEmits<{ found: [matches: FoundMatches | undefined] }>()
const treeId = props.summary.id
pinTree(treeId)
const { tree: other, error, reload } = useTreeData(() => treeId)
const linked = computed(() => props.links.same.flatMap(({ personId, other: one }): Pair[] => (one.treeId === treeId ? [[personId, one.id]] : [])))
const print = computed(() => linked.value.map(String).sort().join(' '))

let latest = 0
let last: FoundMatches | undefined
watch([() => props.tree.personOf, () => other.value?.personOf, print], () => {
  if (!other.value) return
  const [request, own, theirs] = [++latest, props.tree, other.value]
  const isSame = last?.own === own.personOf && last.other.personOf === theirs.personOf
  last = { own: own.personOf, other: theirs, list: isSame ? last?.list : undefined }
  emit('found', last)
  runInSlices(stepMatches(own, theirs, linked.value), () => request === latest, (list) => {
    last = { own: own.personOf, other: theirs, list }
    emit('found', last)
  })
}, { immediate: true })
onUnmounted(() => {
  latest++
  emit('found', undefined)
})
</script>

<template>
  <UAlert v-if="error && !other" class="shrink-0" color="error" variant="subtle" icon="i-lucide-triangle-alert" :title="`« ${summary.name} » n’a pas pu être lu`" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void reload() }]" />
</template>
