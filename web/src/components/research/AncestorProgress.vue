<script setup lang="ts">
import { computed } from 'vue'
import type { AncestorProgress } from '../../../../core/research/progress.ts'
import { formatNumber, plural } from '../../data/trees.ts'

/** Où en est l'ascendance, branche par branche. */
const props = defineProps<{ progress: AncestorProgress }>()
const percent = ({ found, expected }: { found: number; expected: number }) => `${Math.round((found / expected) * 100)}%`
const text = computed(() => {
  const { found, expected, generations } = props.progress
  return `${formatNumber(found)} sur ${formatNumber(expected)} possibles en ${plural(generations, 'génération')}`
})
</script>

<template>
  <section aria-label="Avancement">
    <p class="text-[1.8125rem] leading-tight font-bold tracking-tight text-highlighted sm:text-4xl">{{ progress.total === 0 ? 'Aucun ancêtre trouvé' : plural(progress.total, 'ancêtre trouvé', 'ancêtres trouvés') }}</p>
    <p v-if="progress.expected > 0" class="mt-1 text-muted tabular-nums">{{ text }}</p>
    <ul v-if="progress.branches.length > 0" class="mt-4 space-y-2.5" aria-label="Tes quatre branches">
      <li v-for="one in progress.branches" :key="one.branch" class="grid grid-cols-[6.5rem_minmax(0,1fr)_3.5rem] sm:grid-cols-[9rem_minmax(0,1fr)_3.5rem] items-center gap-2.5 text-sm">
        <span class="truncate font-semibold text-highlighted" :title="one.name">{{ one.name }}</span>
        <span class="h-3 overflow-hidden rounded-full bg-primary/12" aria-hidden="true"><span class="block h-full rounded-full bg-primary" :style="{ width: percent(one) }" /></span>
        <span class="text-right whitespace-nowrap text-muted tabular-nums">{{ one.found }} / {{ one.expected }}</span>
      </li>
    </ul>
  </section>
</template>
