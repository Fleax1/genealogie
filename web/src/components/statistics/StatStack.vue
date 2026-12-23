<script setup lang="ts">
import type { Body, Cell } from '../../../../core/statistics/stat-views.ts'
import { SMALL_COUNT } from '../../../../core/statistics/stat-source.ts'
import { formatNumber, plural } from '../../data/trees.ts'

/** Répartition en niveaux ordonnés, une barre par siècle ou par génération. Toutes les barres ont la même longueur : elles montrent des parts. */
defineProps<{ body: Extract<Body, { kind: 'stack' }>; isTable: boolean }>()
const emit = defineEmits<{ open: [cell: Cell] }>()
const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)} %`
const name = (level: string, label: string, cell: Cell, total: number) => `${label}, ${level.toLowerCase()} : ${plural(cell.count, cell.noun)}, ${percent(cell.count, total)}`
</script>

<template>
  <ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-toned" aria-label="Légende">
    <li v-for="(level, rank) in body.levels" :key="level" class="flex items-center gap-1.5"><span class="level size-2.5 rounded-[3px]" :data-level="rank" /> {{ level }}</li>
  </ul>
  <div v-if="isTable" class="mt-3 overflow-x-auto" tabindex="0">
    <table class="w-full text-sm tabular-nums">
      <thead class="text-muted"><tr class="border-b border-default"><td /><th v-for="level in body.levels" :key="level" class="px-1 py-2 text-right align-bottom font-medium">{{ level }}</th><th class="py-2 pl-1 text-right align-bottom font-medium">Effectif</th></tr></thead>
      <tbody>
        <tr v-for="row in body.rows" :key="row.key" class="border-b border-default last:border-0">
          <th scope="row" class="py-1.5 pr-2 text-left font-normal text-default">{{ row.label }}</th>
          <td v-for="(cell, rank) in row.cells" :key="cell.key" class="px-1 py-1.5 text-right">
            <button v-if="cell.count" type="button" class="min-w-8 cursor-pointer rounded-sm py-1 text-right text-highlighted underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary" :aria-label="name(body.levels[rank]!, row.label, cell, row.total)" @click="emit('open', cell)">{{ formatNumber(cell.count) }}</button>
            <span v-else class="text-dimmed">0</span>
          </td>
          <td class="py-1.5 pl-1 text-right text-muted">{{ formatNumber(row.total) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <ul v-else class="mt-3 space-y-2.5">
    <li v-for="row in body.rows" :key="row.key">
      <div class="flex justify-between gap-3 text-sm">
        <span class="text-default">{{ row.label }}</span>
        <span class="tabular-nums" :class="row.total < SMALL_COUNT ? 'text-warning' : 'text-muted'" :title="row.total < SMALL_COUNT ? 'Petit effectif' : undefined">{{ plural(row.total, row.cells[0]!.noun) }}</span>
      </div>
      <div class="mt-1 flex h-7 gap-0.5 overflow-hidden rounded-md">
        <template v-for="(cell, rank) in row.cells" :key="cell.key">
          <button
            v-if="cell.count" type="button" class="level min-w-1.5 cursor-pointer overflow-hidden text-xs font-medium tabular-nums hover:brightness-95 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ui-text-highlighted)"
            :data-level="rank" :style="{ flexGrow: cell.count, flexBasis: 0 }" :aria-label="name(body.levels[rank]!, row.label, cell, row.total)" :title="`${body.levels[rank]} : ${formatNumber(cell.count)}`" @click="emit('open', cell)"
          >
            <span v-if="cell.count / row.total >= 0.16">{{ percent(cell.count, row.total) }}</span>
          </button>
        </template>
      </div>
    </li>
  </ul>
</template>
