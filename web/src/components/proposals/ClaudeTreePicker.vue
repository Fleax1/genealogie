<script setup lang="ts">
import type { ClaudeTreeAccess } from '../../../../core/proposals/claude-link.ts'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import TreeDot from '../tree/TreeDot.vue'

/** Choix des arbres ouverts à Claude et, pour chacun, des personnes vivantes. */
defineProps<{ trees: readonly TreeSummary[] }>()
const chosen = defineModel<ClaudeTreeAccess[]>({ required: true })

const accessTo = (id: number) => chosen.value.find(({ treeId }) => treeId === id)
const choose = (id: number, isChosen: boolean) => {
  const others = chosen.value.filter(({ treeId }) => treeId !== id)
  chosen.value = isChosen ? [...others, { treeId: id, seesLiving: false }] : others
}
const showLiving = (id: number, seesLiving: boolean) =>
  (chosen.value = chosen.value.map((one) => (one.treeId === id ? { ...one, seesLiving } : one)))
</script>

<template>
  <ul class="divide-y divide-default rounded-xl bg-default ring ring-default">
    <li v-for="tree in trees" :key="tree.id" class="space-y-3 px-4 py-4" :aria-label="tree.name">
      <div class="flex items-center gap-3">
        <UCheckbox
          :model-value="accessTo(tree.id) !== undefined"
          :label="tree.name"
          size="lg"
          class="min-w-0 flex-1"
          :ui="{ label: 'break-words' }"
          @update:model-value="choose(tree.id, $event === true)"
        />
        <TreeDot :color="tree.color" />
      </div>
      <USwitch
        v-if="accessTo(tree.id)"
        class="ml-7"
        :model-value="accessTo(tree.id)!.seesLiving"
        label="Montrer les personnes vivantes"
        :description="accessTo(tree.id)!.seesLiving ? 'Claude lit leurs noms, dates, lieux et notes.' : 'Claude voit seulement « Personne vivante ».'"
        @update:model-value="showLiving(tree.id, $event)"
      />
    </li>
  </ul>
</template>
