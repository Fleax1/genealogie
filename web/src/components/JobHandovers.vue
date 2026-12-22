<script setup lang="ts">
import { computed } from 'vue'
import { HANDOVERS, jobHandovers, type Handover, type Selection } from '../../../core/statistics.ts'
import { HANDOVER_LABELS } from '../statistics.ts'
import { formatNumber } from '../trees.ts'
import StatCard from './StatCard.vue'

const props = defineProps<{ selection: Selection }>()
const emit = defineEmits<{ open: [which: Handover | 'any', part: 'same' | 'known'] }>()
const counts = computed(() => jobHandovers(props.selection))
const rows = computed(() => HANDOVERS.map((key) => ({ key, label: HANDOVER_LABELS[key], known: counts.value[key].known.length, same: counts.value[key].same.length })))
const total = computed(() => ({ known: counts.value.any.known.length, same: counts.value.any.same.length }))
</script>

<template>
  <StatCard title="De parent à enfant" help="Enfants qui ont exercé un métier de leur père ou de leur mère, quand les deux sont connus.">
    <p v-if="total.known === 0" class="text-sm text-muted">Aucun enfant dont le métier et celui d’un parent sont connus.</p>
    <template v-else>
      <p class="text-default">
        <component :is="total.same ? 'button' : 'span'" :type="total.same ? 'button' : undefined" class="text-2xl font-semibold text-highlighted" :class="total.same && 'cursor-pointer rounded-sm hover:text-primary'" @click="total.same && emit('open', 'any', 'same')">{{ formatNumber(total.same) }}</component>
        sur
        <button type="button" class="cursor-pointer rounded-sm underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary" @click="emit('open', 'any', 'known')">{{ formatNumber(total.known) }} {{ total.known < 2 ? 'enfant' : 'enfants' }}</button>
      </p>
      <ul class="mt-4 space-y-1">
        <li v-for="row in rows" :key="row.key">
          <component
            :is="row.same ? 'button' : 'div'" :type="row.same ? 'button' : undefined" class="-mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-2 text-left text-sm"
            :class="row.same && 'cursor-pointer hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary'" @click="row.same && emit('open', row.key, 'same')"
          >
            <span class="flex justify-between gap-3"><span class="text-default">{{ row.label }}</span><span class="text-muted tabular-nums">{{ row.known ? `${formatNumber(row.same)} sur ${formatNumber(row.known)}` : 'aucun cas connu' }}</span></span>
            <span class="mt-1.5 block h-2 overflow-hidden rounded-full bg-(--chart-main)/15"><span class="block h-full rounded-full bg-(--chart-main)" :style="{ width: `${row.known ? (100 * row.same) / row.known : 0}%` }" /></span>
          </component>
        </li>
      </ul>
    </template>
  </StatCard>
</template>
