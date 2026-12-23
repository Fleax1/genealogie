<script setup lang="ts">
import { computed, onUnmounted, watch } from 'vue'
import { repositoryFinder, roadmapRows } from '../../../../core/research/roadmap.ts'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import { useAncestorFilter } from '../../data/ancestor-filter.ts'
import { useJournal } from '../../data/journal.ts'
import { today, useMissing } from '../../data/missing.ts'
import { usePlaces } from '../../data/places.ts'
import type { TreeErrands } from '../../data/roadmap.ts'
import { pinTree, useTreeData } from '../../data/tree-data.ts'

/** Lit un arbre et donne ses actes à chercher. N'affiche qu'une panne : la liste ne doit jamais paraître complète sans lui. */
const props = defineProps<{ summary: TreeSummary }>()
const emit = defineEmits<{ ready: [errands: TreeErrands | undefined] }>()
const treeId = props.summary.id
pinTree(treeId)
const { error: treeError, reload } = useTreeData(() => treeId)
const { tree, statusesOf, periodsOf } = useMissing(() => treeId)
const { ancestors } = useAncestorFilter(() => treeId)
const { check, journal, error: journalError, retry: retryJournal } = useJournal(() => treeId)
const { gazetteer, placeOf, error: placeError, retry: retryPlaces } = usePlaces(() => tree.value)

const rows = computed(() => {
  if (!tree.value || !statusesOf.value || !periodsOf.value || !journal.value || !placeOf.value || !gazetteer.value) return undefined
  const source = { tree: tree.value, statusesOf: statusesOf.value, periodsOf: periodsOf.value, today: today(), checkJournal: check.value }
  return roadmapRows(treeId, source, tree.value.personOf.keys(), repositoryFinder(tree.value, gazetteer.value))
})
watch([rows, ancestors], () => emit('ready', rows.value && { tree: tree.value!, ancestors: ancestors.value, rows: rows.value }), { immediate: true })
onUnmounted(() => emit('ready', undefined))

const error = computed(() => {
  if (treeError.value && !tree.value) return treeError.value
  if (journalError.value && !journal.value) return journalError.value
  return placeError.value ? 'Les listes de communes n’ont pas pu être lues.' : ''
})
const retry = () => Promise.all([reload(), retryJournal(), retryPlaces()])
</script>

<template>
  <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :title="`« ${summary.name} » n’a pas pu être lu`" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void retry() }]" />
</template>
