<script setup lang="ts">
import { computed } from 'vue'
import type { AdoptionChoice } from '../../../../core/edit/adoption.ts'
import type { EventInput } from '../../../../core/edit/edit.ts'

/** Sorte d'adoption et qui adopte. Tout est facultatif : l'acte n'est pas toujours là. */
const props = defineProps<{ /** Absents : qui adopte ne se choisit pas ici. */ choices?: readonly AdoptionChoice[] | undefined }>()
const event = defineModel<EventInput>({ required: true })

const KINDS = [{ value: 'simple', label: 'Simple' }, { value: 'plénière', label: 'Plénière' }]
const NONE = 'none'
const keyOf = ({ family, by }: { family: string; by: string }) => (family ? `${family} ${by}` : NONE)
const items = computed(() => [{ value: NONE, label: 'Non précisé' }, ...(props.choices ?? []).map((one) => ({ value: keyOf(one), label: one.label }))])
const chosen = computed(() => keyOf(event.value.adoption ?? { family: '', by: '' }))
function choose(key: unknown) {
  const { family, by } = props.choices?.find((one) => keyOf(one) === key) ?? { family: '', by: '' as const }
  event.value.adoption = { family, by }
}
</script>

<template>
  <UFormField label="Sorte d’adoption" help="Facultatif. Un autre mot peut s’écrire.">
    <div class="flex flex-wrap items-center gap-2">
      <UInput v-model="event.type" size="lg" class="min-w-40 flex-1" autocomplete="off" />
      <UButton v-for="kind in KINDS" :key="kind.value" color="neutral" size="lg" :variant="event.type === kind.value ? 'solid' : 'outline'" :aria-pressed="event.type === kind.value" @click="event.type = event.type === kind.value ? '' : kind.value">{{ kind.label }}</UButton>
    </div>
  </UFormField>
  <UFormField v-if="choices" label="Qui adopte ?" :help="choices.length === 0 ? 'Pour le dire, ajoute d’abord le parent adoptif : dans « Famille », Ajouter un proche, avec la filiation « Adoption ».' : undefined">
    <USelect :model-value="chosen" :items="items" size="lg" class="w-full" :disabled="choices.length === 0" @update:model-value="choose" />
  </UFormField>
</template>
