<script setup lang="ts">
import { computed } from 'vue'
import { FIELD_LABELS, isSought, STATE_LABELS, type FieldStatus, type MissingField } from '../../../../core/research/missing.ts'
import { statusDetail } from '../../../../core/research/missing-list.ts'
import type { Period } from '../../../../core/tree/periods.ts'
import { STATE_LOOKS } from '../../data/missing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import PeriodClues from './PeriodClues.vue'

/** Une information : son état, où la chercher, et de quoi l'ignorer si elle est introuvable. */
const props = defineProps<{ tree: LoadedTree; field: MissingField; status: FieldStatus; period?: Period | undefined; name?: string; canMark: boolean }>()
defineEmits<{ mark: [isMarked: boolean] }>()
const detail = computed(() => statusDetail(props.status))
</script>

<template>
  <div class="w-72 space-y-3 p-4 text-sm" role="group" :aria-label="FIELD_LABELS[field]">
    <div>
      <p v-if="name" class="text-xs text-muted">{{ name }}</p>
      <p class="flex items-center gap-2 font-semibold text-highlighted">
        <UIcon :name="STATE_LOOKS[status.state].icon" class="size-4" :class="STATE_LOOKS[status.state].color" />
        {{ FIELD_LABELS[field] }} : {{ STATE_LABELS[status.state].toLowerCase() }}
      </p>
    </div>
    <p v-if="status.text" class="break-words text-default">{{ status.text }}</p>
    <p v-if="detail" class="text-muted">{{ detail }}</p>
    <div v-if="period" class="border-t border-default pt-3">
      <p class="text-xs text-muted">Période probable</p>
      <PeriodClues :tree="tree" :period="period" />
    </div>
    <template v-if="canMark">
      <UButton v-if="status.state === 'ignored'" color="neutral" variant="subtle" icon="i-lucide-undo-2" @click="$emit('mark', false)">Signaler à nouveau</UButton>
      <div v-else-if="isSought(status.state)" class="space-y-2">
        <UButton color="neutral" variant="subtle" icon="i-lucide-bell-off" @click="$emit('mark', true)">Ignorer</UButton>
        <p class="text-xs text-muted">Si elle est introuvable ou n’a pas lieu d’être. Ce qui est déjà connu est gardé.</p>
      </div>
    </template>
  </div>
</template>
