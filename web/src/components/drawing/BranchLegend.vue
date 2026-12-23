<script setup lang="ts">
import { BRANCH_LABELS, BRANCHES } from '../../../../core/tree/ancestors.ts'
import { useBranchColors } from '../../ui/branch-colors.ts'

/** Légende des quatre branches. Chaque couleur s'éteint et se rallume d'un clic. */
const { isOn, isShown, toggle } = useBranchColors()
</script>

<template>
  <div class="tree-float flex items-center gap-1 p-1">
    <UButton :color="isOn ? 'primary' : 'neutral'" :variant="isOn ? 'subtle' : 'ghost'" icon="i-lucide-palette" size="lg" role="switch" :aria-checked="isOn" aria-label="Couleurs des branches" title="Couleurs des branches" @click="isOn = !isOn" />
    <ul v-if="isOn" class="grid grid-cols-2 gap-x-1 lg:flex" aria-label="Branches">
      <li v-for="branch in BRANCHES" :key="branch">
        <button
          type="button"
          class="flex w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs whitespace-nowrap hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary sm:px-2 sm:text-sm lg:py-2"
          :class="isShown(branch) ? 'text-default' : 'text-dimmed line-through'"
          :aria-pressed="isShown(branch)"
          @click="toggle(branch)"
        >
          <span class="h-3.5 w-1.5 rounded-full" :style="{ background: isShown(branch) ? `var(--branch-${branch})` : 'var(--ui-border-accented)' }" />
          {{ BRANCH_LABELS[branch] }}
        </button>
      </li>
    </ul>
  </div>
</template>
