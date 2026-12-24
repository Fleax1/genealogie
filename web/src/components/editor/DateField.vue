<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatDate } from '../../../../core/dates/date-format.ts'
import { DATE_PRECISIONS, hasTwoDates, joinDateInput, readDateInput, splitDateInput, typeDate, type DateParts, type DatePrecision } from '../../../../core/dates/date-input.ts'

/** Date en français : une précision dans la liste, puis la date. Elle se lit au fil de la frappe, et l'appli dit ce qu'elle a compris. */
const { label = 'Date', isBrief } = defineProps<{ label?: string; /** Sans exemple, quand un autre champ le donne déjà. */ isBrief?: boolean }>()
const date = defineModel<string>({ required: true })

const LABELS: Record<DatePrecision, string> = {
  exact: 'Exacte', about: 'Vers', before: 'Avant', after: 'Après', between: 'Entre', period: 'De … à …', from: 'Depuis', to: 'Jusqu’à',
}
const items = DATE_PRECISIONS.map((value) => ({ value, label: LABELS[value] }))

const parts = ref<DateParts>(splitDateInput(date.value))
let written = date.value
watch(date, (text) => {
  if (text !== written) parts.value = splitDateInput(text)
  written = text
})
function write(next: DateParts) {
  parts.value = next
  written = joinDateInput(next)
  date.value = written
}

/** Ce que disent les mots écrits dans le champ. Ils l'emportent sur la liste. */
const typed = computed(() => splitDateInput(parts.value.first))
const precision = computed(() => (typed.value.precision === 'exact' ? parts.value.precision : typed.value.precision))
const hasSecond = computed(() => hasTwoDates(parts.value.precision) && typed.value.precision === 'exact')

function typeFirst(text: string) {
  const first = typeDate(parts.value.first, text)
  const read = splitDateInput(first)
  // « vers 1903 » passe dans la liste. Deux dates restent dans le champ : le curseur ne doit pas changer de place.
  const isMoved = read.precision !== undefined && read.precision !== 'exact' && !hasTwoDates(read.precision)
  write(isMoved ? read : { ...parts.value, first })
}
function choose(chosen: DatePrecision) {
  const from = typed.value.precision === 'exact' ? parts.value : typed.value
  write({ ...from, precision: chosen, second: hasTwoDates(chosen) ? from.second : '' })
}

const isBlank = computed(() => date.value.trim() === '')
const isIncomplete = computed(() => hasSecond.value && !isBlank.value && (parts.value.first.trim() === '' || parts.value.second.trim() === ''))
const understood = computed(() => {
  const read = isBlank.value ? undefined : readDateInput(date.value.trim())
  return read === undefined ? undefined : formatDate(read)
})
const help = computed(() => {
  if (isBlank.value) return isBrief ? undefined : 'Par exemple : 1802, 12031802, 12 mars 1802, 14 brumaire an IX.'
  if (isIncomplete.value) return 'Il manque une des deux dates.'
  return understood.value === undefined
    ? 'Date non comprise. Elle sera gardée telle quelle, sans servir aux calculs.'
    : `Compris : ${understood.value}`
})
</script>

<template>
  <UFormField :label="label" :help="help" :ui="{ help: isBlank ? '' : understood === undefined ? 'text-warning' : 'text-primary' }">
    <div class="flex flex-wrap gap-2">
      <!-- Chaque champ en plus a son propre UFormField : l'étiquette reste liée à la date. -->
      <UFormField class="shrink-0 grow basis-28">
        <USelect :model-value="precision" :items="items" size="lg" class="w-full" aria-label="Précision" placeholder="Autre" @update:model-value="choose($event as DatePrecision)" />
      </UFormField>
      <UInput :model-value="parts.first" size="lg" class="grow-[4] basis-44" autocomplete="off" @update:model-value="typeFirst(String($event))" />
      <div v-if="hasSecond" class="flex basis-full items-center gap-3">
        <span class="text-sm text-muted" aria-hidden="true">{{ precision === 'between' ? 'et' : 'à' }}</span>
        <UFormField class="grow">
          <UInput :model-value="parts.second" size="lg" class="w-full" autocomplete="off" :aria-label="`${label} : fin`" @update:model-value="write({ ...parts, second: typeDate(parts.second, String($event)) })" />
        </UFormField>
      </div>
    </div>
  </UFormField>
</template>
