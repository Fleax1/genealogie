<script setup lang="ts">
import { computed, ref } from 'vue'
import { FIELD_LABELS, isSought, MISSING_FIELDS, STATE_LABELS, type MissingField } from '../../../../core/research/missing.ts'
import { PERIOD_FIELDS, type PeriodField } from '../../../../core/tree/periods.ts'
import { canEdit } from '../../../../core/sharing/sharing.ts'
import { shownFields, STATE_LOOKS, useMissing } from '../../data/missing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { summaryOf } from '../../data/trees.ts'
import GapDetail from '../research/GapDetail.vue'

/** Ce qui reste à chercher sur une personne. Chaque information peut être ignorée ici, comme dans l'onglet Lacunes. */
const props = defineProps<{ tree: LoadedTree; personId: number }>()
const { statusesOf, periodsOf, mark } = useMissing(() => props.tree.treeId)

const canMark = computed(() => {
  const summary = summaryOf(props.tree.treeId)
  return summary !== undefined && canEdit(summary.access)
})
const statuses = computed(() => statusesOf.value?.(props.personId))
const fields = computed(() => {
  const all = statuses.value
  return all ? MISSING_FIELDS.filter((field) => shownFields.value.includes(field) && (isSought(all[field].state) || all[field].state === 'ignored')) : []
})
const periodOf = (field: MissingField) => (PERIOD_FIELDS.includes(field as PeriodField) ? periodsOf.value?.(props.personId)[field as PeriodField] : undefined)

const open = ref<MissingField>()
function change(field: MissingField, isMarked: boolean) {
  open.value = undefined
  void mark([props.personId], field, isMarked)
}
</script>

<template>
  <section v-if="statuses && fields.length > 0" aria-label="À chercher">
    <h3 class="mb-3 text-lg font-semibold text-highlighted">À chercher</h3>
    <ul class="flex flex-wrap gap-2">
      <li v-for="field in fields" :key="field">
        <UPopover :open="open === field" :content="{ align: 'start' }" @update:open="open = $event ? field : undefined">
          <UButton color="neutral" :variant="statuses[field].state === 'ignored' ? 'ghost' : 'outline'" :aria-label="`${FIELD_LABELS[field]} : ${STATE_LABELS[statuses[field].state].toLowerCase()}`">
            <UIcon :name="STATE_LOOKS[statuses[field].state].icon" class="size-4" :class="STATE_LOOKS[statuses[field].state].color" />
            <span :class="statuses[field].state === 'ignored' && 'text-muted'">{{ FIELD_LABELS[field] }}</span>
            <span class="font-normal text-muted">{{ STATE_LABELS[statuses[field].state].toLowerCase() }}</span>
          </UButton>
          <template #content>
            <GapDetail :tree="tree" :field="field" :status="statuses[field]" :period="periodOf(field)" :can-mark="canMark" @mark="change(field, $event)" />
          </template>
        </UPopover>
      </li>
    </ul>
  </section>
</template>
