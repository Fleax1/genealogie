<script setup lang="ts">
import { BRANCH_LABELS, BRANCHES } from '../../../../core/tree/ancestors.ts'
import { useBranchColors } from '../../ui/branch-colors.ts'

/** Couleurs des quatre branches, dans « Affichage » : toutes d'un geste, ou une par une. */
const { isOn, isShown, toggle } = useBranchColors()
</script>

<template>
  <div class="space-y-2">
    <USwitch v-model="isOn" class="flex-row-reverse justify-between" :ui="{ wrapper: 'ms-0' }" label="Couleurs des branches" />
    <ul v-if="isOn" class="grid grid-cols-2 gap-2" aria-label="Branches">
      <li v-for="branch in BRANCHES" :key="branch">
        <button
          type="button" class="flex h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-medium whitespace-nowrap ring ring-inset hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
          :class="isShown(branch) ? 'text-highlighted ring-accented' : 'text-dimmed line-through ring-default'" :aria-pressed="isShown(branch)" @click="toggle(branch)"
        >
          <span class="size-3 rounded-full" :style="{ background: isShown(branch) ? `var(--branch-${branch})` : 'var(--ui-border-accented)' }" />
          {{ BRANCH_LABELS[branch] }}
        </button>
      </li>
    </ul>
  </div>
</template>
