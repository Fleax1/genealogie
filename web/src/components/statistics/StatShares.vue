<script setup lang="ts">
import type { Body, Cell } from '../../../../core/statistics/stat-views.ts'
import { formatNumber } from '../../data/trees.ts'

/** Parts : combien, sur combien de cas connus. */
defineProps<{ body: Extract<Body, { kind: 'shares' }> }>()
const emit = defineEmits<{ open: [cell: Cell] }>()
</script>

<template>
  <ul class="space-y-1">
    <li v-for="{ key, label, same, known } in body.rows" :key="key" class="relative -mx-2 rounded-md px-2 py-2 text-sm" :class="{ 'hover:bg-elevated': same.count > 0 }">
      <div class="flex justify-between gap-3">
        <button v-if="same.count" type="button" class="cursor-pointer text-left text-default after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-primary" @click="emit('open', same)">{{ label }}</button>
        <span v-else class="text-default">{{ label }}</span>
        <span class="shrink-0 text-muted tabular-nums">
          <template v-if="known.count">{{ formatNumber(same.count) }} sur <button type="button" class="relative cursor-pointer rounded-sm underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary" :aria-label="`${known.title} : ${known.count}`" @click="emit('open', known)">{{ formatNumber(known.count) }}</button></template>
          <template v-else>aucun cas connu</template>
        </span>
      </div>
      <span class="mt-1.5 block h-2 overflow-hidden rounded-full bg-(--chart-main)/15"><span class="block h-full rounded-full bg-(--chart-main)" :style="{ width: `${known.count ? (100 * same.count) / known.count : 0}%` }" /></span>
    </li>
  </ul>
</template>
