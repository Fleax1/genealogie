<script setup lang="ts">
import { computed } from 'vue'
import { crossJobs, OTHERS, type Facts, type JobAxis, type JobGroup, type Selection } from '../../../core/statistics.ts'
import { columnLabel, GRID_COLUMNS, GRID_ROWS } from '../statistics.ts'
import { formatNumber, plural } from '../trees.ts'
import StatCard from './StatCard.vue'

/** Métiers croisés avec les siècles ou les communes. Chaque case ouvre sa liste. */
const props = defineProps<{ facts: Facts; selection: Selection; groups: readonly JobGroup[] }>()
const axis = defineModel<JobAxis>('axis', { required: true })
const emit = defineEmits<{ open: [axis: JobAxis, row: string, column: string] }>()

const grid = computed(() => crossJobs(props.selection, props.groups, axis.value, GRID_ROWS, GRID_COLUMNS))
const highest = computed(() => grid.value.rows.reduce((max, { cells }) => Math.max(max, ...[...cells.values()].map((ids) => ids.length)), 1))
const labels = computed(() => new Map(props.groups.map(({ key, label }) => [key, label])))
const rowLabel = (key: string) => (key === OTHERS ? 'Autres métiers' : labels.value.get(key)!)
/** La racine carrée laisse voir les petites valeurs à côté d'une très grande. */
const heat = (count: number) => `${Math.round(8 + 47 * Math.sqrt(count / highest.value))}%`
const HELP: Record<JobAxis, string> = {
  century: 'Date du métier, sinon les 30 ans de la personne, sinon son mariage ou son décès.',
  commune: 'Lieu du métier, sinon du décès, sinon de la naissance.',
}
</script>

<template>
  <StatCard :title="axis === 'century' ? 'Métiers par siècle' : 'Métiers par commune'" :help="HELP[axis]">
    <template #actions>
      <UFieldGroup class="shrink-0">
        <UButton
          v-for="{ value, label } in [{ value: 'century' as const, label: 'Siècle' }, { value: 'commune' as const, label: 'Commune' }]" :key="value" size="sm"
          :color="axis === value ? 'primary' : 'neutral'" :variant="axis === value ? 'subtle' : 'outline'" :aria-pressed="axis === value" @click="axis = value"
        >
          {{ label }}
        </UButton>
      </UFieldGroup>
    </template>
    <div class="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5" tabindex="0" role="region" :aria-label="axis === 'century' ? 'Tableau des métiers par siècle' : 'Tableau des métiers par commune'">
      <table class="w-full border-separate border-spacing-0.5 text-sm">
        <thead>
          <tr>
            <td />
            <th v-for="column in grid.columns" :key="column.key" scope="col" class="max-w-28 min-w-12 px-1 pb-1 text-center align-bottom text-xs font-medium text-muted" :title="columnLabel(axis, column.key, facts)">
              <span class="line-clamp-2 break-words">{{ columnLabel(axis, column.key, facts) }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in grid.rows" :key="row.key">
            <th scope="row" class="sticky left-0 z-[1] max-w-32 truncate bg-default pr-2 text-left font-medium text-highlighted sm:max-w-44" :title="rowLabel(row.key)">{{ rowLabel(row.key) }}</th>
            <td v-for="column in grid.columns" :key="column.key" class="p-0">
              <button
                v-if="row.cells.has(column.key)" type="button" :style="{ '--heat': heat(row.cells.get(column.key)!.length) }"
                class="heat-cell h-9 w-full cursor-pointer rounded-sm font-medium text-highlighted tabular-nums hover:outline-2 hover:outline-primary focus-visible:outline-2 focus-visible:outline-primary"
                :aria-label="`${rowLabel(row.key)}, ${columnLabel(axis, column.key, facts)} : ${plural(row.cells.get(column.key)!.length, 'personne')}`" @click="emit('open', axis, row.key, column.key)"
              >
                {{ formatNumber(row.cells.get(column.key)!.length) }}
              </button>
              <div v-else class="h-9 rounded-sm bg-elevated/40" />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </StatCard>
</template>
