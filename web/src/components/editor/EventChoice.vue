<script setup lang="ts">
import { computed } from 'vue'
import { FAMILY_EVENT_CHOICES, PERSON_EVENT_CHOICES, type EditableRecord } from '../../../../core/edit/edit.ts'
import { eventLabel } from '../../../../core/text/labels.ts'
import { displayName } from '../../../../core/text/names.ts'
import type { LoadedTree } from '../../data/tree-data.ts'

/** Sorte d'un nouvel événement, avec la fiche qui le reçoit : « 12.OCCU ». La première fiche est celle de la personne, les autres ses unions. */
const props = defineProps<{ tree: LoadedTree; records: readonly EditableRecord[]; partnersOf: (familyId: number) => number[] }>()
const choice = defineModel<string>({ required: true })

const titleOf = ({ recordId }: EditableRecord, isPerson: boolean) => {
  if (isPerson) return 'Cette personne'
  const partners = props.partnersOf(recordId).map((id) => displayName(props.tree.personOf.get(id)))
  return partners.length > 0 ? `Union avec ${partners.join(' et ')}` : 'Union sans conjoint connu'
}
const choices = computed(() => props.records.map((record, rank) => [
  { type: 'label' as const, label: titleOf(record, rank === 0) },
  ...(rank === 0 ? PERSON_EVENT_CHOICES : FAMILY_EVENT_CHOICES).map((tag) => ({ value: `${record.recordId}.${tag}`, label: tag === 'EVEN' ? 'Autre événement' : tag === 'FACT' ? 'Autre information' : eventLabel(tag) })),
]))
</script>

<template>
  <UFormField label="Quel événement ?">
    <USelect v-model="choice" :items="choices" size="lg" class="w-full" placeholder="Choisis dans la liste" />
  </UFormField>
</template>
