<script setup lang="ts">
import { computed } from 'vue'
import { displayName } from '../../../../core/text/names.ts'
import type { LoadedTree } from '../../data/tree-data.ts'

const props = defineProps<{ tree: LoadedTree; personId: number }>()
const person = computed(() => props.tree.personOf.get(props.personId))
</script>

<template>
  <RouterLink
    v-if="person"
    :to="{ name: 'person', params: { treeId: tree.treeId, personId } }"
    class="rounded-sm font-medium text-highlighted underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary hover:decoration-current"
  >{{ displayName(person) }}</RouterLink>
</template>
