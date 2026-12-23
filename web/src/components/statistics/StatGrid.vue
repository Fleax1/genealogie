<script setup lang="ts">
import type { Body, Cell } from '../../../../core/statistics/stat-views.ts'

/** Tableau croisé teinté. Chaque case ouvre sa liste. */
defineProps<{ body: Extract<Body, { kind: 'grid' }> }>()
const emit = defineEmits<{ open: [cell: Cell] }>()
</script>

<template>
  <div class="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5" tabindex="0" role="region" :aria-label="body.label">
    <table class="w-full border-separate border-spacing-0.5 text-sm">
      <thead>
        <tr>
          <td />
          <th v-for="column in body.columns" :key="column.key" scope="col" class="max-w-28 min-w-12 px-1 pb-1 text-center align-bottom text-xs font-medium text-muted" :title="column.label">
            <span class="line-clamp-2 break-words">{{ column.label }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in body.rows" :key="row.key">
          <th scope="row" class="sticky left-0 z-[1] max-w-32 truncate bg-default pr-2 text-left font-medium text-highlighted sm:max-w-44" :title="row.label">{{ row.label }}</th>
          <td v-for="(item, rank) in row.cells" :key="body.columns[rank]!.key" class="p-0">
            <button
              v-if="item" type="button" :style="{ '--heat': `${Math.round(8 + 47 * item.heat)}%` }"
              class="heat-cell h-9 w-full cursor-pointer rounded-sm px-1 font-medium whitespace-nowrap text-highlighted tabular-nums hover:outline-2 hover:outline-primary focus-visible:outline-2 focus-visible:outline-primary"
              :title="item.hint" :aria-label="`${row.label}, ${body.columns[rank]!.label} : ${item.hint}`" @click="emit('open', item.cell)"
            >
              {{ item.text }}
            </button>
            <div v-else class="h-9 rounded-sm bg-elevated/40" />
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
