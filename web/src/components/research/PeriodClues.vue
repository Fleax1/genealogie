<script setup lang="ts">
import { computed } from 'vue'
import type { Period } from '../../../../core/tree/periods.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import PersonLink from '../person/PersonLink.vue'

/** Une période probable et les deux indices qui la bornent. */
const props = defineProps<{ tree: LoadedTree; period: Period }>()
const clues = computed(() => [
  ...(props.period.from ? [{ side: 'Au plus tôt', ...props.period.from }] : []),
  ...(props.period.to ? [{ side: 'Au plus tard', ...props.period.to }] : []),
])
const title = computed(() => props.period.text.charAt(0).toUpperCase() + props.period.text.slice(1))
</script>

<template>
  <div class="text-sm">
    <p class="font-semibold text-highlighted tabular-nums">{{ title }}</p>
    <dl class="mt-2 space-y-2">
      <div v-for="clue in clues" :key="clue.side">
        <dt class="text-xs text-muted">{{ clue.side }}</dt>
        <dd class="break-words text-default">
          {{ clue.label }}<template v-for="(id, rank) in clue.personIds" :key="id">{{ rank > 0 ? ' et ' : ' ' }}<PersonLink :tree="tree" :person-id="id" /></template><template v-if="clue.date">, <span class="inline-block">{{ clue.date }}</span></template>
          <span v-if="clue.rule" class="block text-xs text-muted">{{ clue.rule.charAt(0).toUpperCase() + clue.rule.slice(1) }}</span>
        </dd>
      </div>
    </dl>
  </div>
</template>
