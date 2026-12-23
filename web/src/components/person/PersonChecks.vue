<script setup lang="ts">
import { computed } from 'vue'
import { concerns, isImpossible, RULE_LABELS } from '../../../../core/research/checks.ts'
import { displayName } from '../../../../core/text/names.ts'
import { useChecks } from '../../data/checks.ts'
import type { LoadedTree } from '../../data/tree-data.ts'

/** Incohérences qui citent une personne, sur sa fiche. Chacune s'ouvre dans son écran. */
const props = defineProps<{ tree: LoadedTree; personId: number }>()
const { split } = useChecks(() => props.tree.treeId)
const issues = computed(() => split.value?.open.filter((one) => concerns(one, (id) => id === props.personId)) ?? [])
</script>

<template>
  <section v-if="issues.length > 0" aria-label="À vérifier">
    <h3 class="mb-3 text-lg font-semibold text-highlighted">À vérifier</h3>
    <ul class="flex flex-wrap gap-2">
      <li v-for="issue in issues" :key="issue.key" class="max-w-full">
        <UButton color="neutral" variant="outline" class="max-w-full" :to="{ name: 'checks', params: { treeId: tree.treeId }, query: { point: issue.key } }">
          <UIcon name="i-lucide-triangle-alert" class="size-4 shrink-0" :class="isImpossible(issue.rule) ? 'text-error' : 'text-warning'" />
          <span class="min-w-0 truncate">{{ RULE_LABELS[issue.rule] }}<span v-if="!issue.personIds.includes(personId)" class="font-normal text-muted">, {{ displayName(tree.personOf.get(issue.personIds[0]!)) }}</span></span>
        </UButton>
      </li>
    </ul>
  </section>
</template>
