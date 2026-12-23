<script setup lang="ts">
import { computed, ref } from 'vue'
import { VIEWS, type Cell, type ViewId } from '../../../../core/statistics/stat-views.ts'
import { SMALL_COUNT, type ListKey, type Source } from '../../../../core/statistics/stat-source.ts'
import { formatNumber } from '../../data/trees.ts'
import StatBars from './StatBars.vue'
import StatCard from './StatCard.vue'
import StatFigures from './StatFigures.vue'
import StatGrid from './StatGrid.vue'
import StatRanking from './StatRanking.vue'
import StatShares from './StatShares.vue'
import StatStack from './StatStack.vue'

/** Un cadre de statistiques : chiffres clés, dessin, tableau et personnes laissées de côté. */
const props = defineProps<{ id: ViewId; source: Source }>()
const emit = defineEmits<{ open: [key: ListKey]; choose: [value: string] }>()

const isTable = ref(false)
const view = computed(() => VIEWS[props.id](props.source))
const isEmpty = computed(() => {
  const { body } = view.value
  return body.kind === 'bars' ? body.bars.length === 0 : body.rows.length === 0
})
const excluded = computed(() => view.value.excluded.filter(({ count }) => count > 0))
const open = ({ key }: Cell) => emit('open', [props.id, key])
const LINK = 'cursor-pointer rounded-sm underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary'
</script>

<template>
  <StatCard v-model:is-table="isTable" :title="view.title" :help="view.help" :has-table="!isEmpty && ['rank', 'bars', 'stack'].includes(view.body.kind)">
    <template v-if="view.choices" #actions>
      <UFieldGroup class="shrink-0">
        <UButton
          v-for="{ value, label } in view.choices" :key="value" size="sm" :color="source.axis === value ? 'primary' : 'neutral'" :variant="source.axis === value ? 'subtle' : 'outline'"
          :aria-pressed="source.axis === value" @click="emit('choose', value)"
        >
          {{ label }}
        </UButton>
      </UFieldGroup>
    </template>
    <p v-if="isEmpty" class="text-sm text-muted">Rien à calculer avec ces réglages.</p>
    <div v-else class="space-y-4">
      <StatFigures v-if="view.figures.length > 0" :figures="view.figures" @open="open" />
      <UAlert v-if="view.warning" color="warning" variant="subtle" icon="i-lucide-info" :description="view.warning" />
      <div>
        <StatRanking v-if="view.body.kind === 'rank'" v-model:is-table="isTable" :title="view.title" :body="view.body" @open="open" />
        <StatGrid v-else-if="view.body.kind === 'grid'" :body="view.body" @open="open" />
        <StatStack v-else-if="view.body.kind === 'stack'" :body="view.body" :is-table="isTable" @open="open" />
        <StatShares v-else-if="view.body.kind === 'shares'" :body="view.body" @open="open" />
        <table v-else-if="isTable" class="w-full text-sm tabular-nums">
          <tbody>
            <tr v-for="{ label, cell } in view.body.bars" :key="cell.key" class="border-b border-default last:border-0">
              <th scope="row" class="py-1.5 text-left font-normal text-default">{{ label }}</th>
              <td class="py-1.5 text-right"><button v-if="cell.count" type="button" class="min-w-8 py-1 text-right text-highlighted" :class="LINK" @click="open(cell)">{{ formatNumber(cell.count) }}</button><span v-else class="text-dimmed">0</span></td>
            </tr>
          </tbody>
        </table>
        <StatBars v-else :title="view.title" :body="view.body" @open="open" />
      </div>
      <div v-if="view.periods">
        <h3 class="text-sm font-medium text-highlighted">{{ view.periods.title }}</h3>
        <table class="mt-1 w-full text-sm tabular-nums">
          <tbody>
            <tr v-for="{ label, value, cell } in view.periods.rows" :key="cell.key" class="border-b border-default last:border-0">
              <th scope="row" class="py-1 text-left font-normal text-default">{{ label }}</th>
              <td class="py-1 text-right">
                <button type="button" class="cursor-pointer rounded-sm py-1 hover:text-primary" @click="open(cell)"><span class="text-highlighted">{{ value }}</span> <span :class="cell.count < SMALL_COUNT ? 'text-warning' : 'text-muted'">({{ formatNumber(cell.count) }})</span></button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p v-if="excluded.length > 0" class="mt-4 text-sm text-muted">
      Non comptés :
      <template v-for="(cell, rank) in excluded" :key="cell.key">
        <template v-if="rank > 0">, </template><button type="button" :class="LINK" @click="open(cell)">{{ formatNumber(cell.count) }} {{ cell.title.charAt(0).toLowerCase() + cell.title.slice(1) }}</button>
      </template>.
    </p>
  </StatCard>
</template>
