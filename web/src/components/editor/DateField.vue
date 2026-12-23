<script setup lang="ts">
import { computed } from 'vue'
import { formatDate } from '../../../../core/dates/date-format.ts'
import { readDateInput, typeDate } from '../../../../core/dates/date-input.ts'

/** Date en français. Elle se lit au fil de la frappe : l'appli dit ce qu'elle a compris. */
const { label = 'Date', isBrief } = defineProps<{ label?: string; /** Sans exemple, quand un autre champ le donne déjà. */ isBrief?: boolean }>()
const date = defineModel<string>({ required: true })

const isBlank = computed(() => date.value.trim() === '')
const understood = computed(() => {
  const read = isBlank.value ? undefined : readDateInput(date.value.trim())
  return read === undefined ? undefined : formatDate(read)
})
const help = computed(() => {
  if (isBlank.value) return isBrief ? undefined : 'Par exemple : 12031802, 12 mars 1802, vers 1780, avant 1820, 14 brumaire an IX.'
  return understood.value === undefined
    ? 'Date non comprise. Elle sera gardée telle quelle, sans servir aux calculs.'
    : `Compris : ${understood.value}`
})
</script>

<template>
  <UFormField :label="label" :help="help" :ui="{ help: isBlank ? '' : understood === undefined ? 'text-warning' : 'text-primary' }">
    <UInput :model-value="date" size="lg" class="w-full" autocomplete="off" @update:model-value="date = typeDate(date, String($event))" />
  </UFormField>
</template>
