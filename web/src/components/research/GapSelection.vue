<script setup lang="ts">
import { computed, ref } from 'vue'
import { FIELD_LABELS, type MissingField, type Statuses } from '../../../../core/research/missing.ts'
import { markable } from '../../../../core/research/missing-list.ts'
import { formatNumber, plural } from '../../data/trees.ts'

/** Barre d'actions sur les personnes choisies dans le tableau. Un filtre peut changer sans perdre le choix. */
const props = defineProps<{ ids: readonly number[]; fields: readonly MissingField[]; statusesOf: (id: number) => Statuses; isBusy: boolean }>()
const selection = defineModel<ReadonlySet<number>>('selection', { required: true })
const emit = defineEmits<{ mark: [ids: number[], field: MissingField, isMarked: boolean]; close: [] }>()

const isAllChosen = computed(() => props.ids.length > 0 && props.ids.every((id) => selection.value.has(id)))
function toggleAll() {
  const shown = new Set(props.ids)
  selection.value = isAllChosen.value ? new Set([...selection.value].filter((id) => !shown.has(id))) : new Set([...selection.value, ...props.ids])
}
const menus = computed(() =>
  [{ label: 'Ignorer', icon: 'i-lucide-bell-off', isMarked: true }, { label: 'Signaler à nouveau', icon: 'i-lucide-undo-2', isMarked: false }].map((menu) => ({
    ...menu,
    choices: props.fields.flatMap((field) => {
      const ids = markable(selection.value, field, props.statusesOf, menu.isMarked)
      return ids.length > 0 ? [{ field, ids }] : []
    }),
  })))
const opened = ref<string>()
function mark(ids: number[], field: MissingField, isMarked: boolean) {
  opened.value = undefined
  emit('mark', ids, field, isMarked)
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2 border-b border-default bg-default px-3 py-2.5 sm:px-6" role="region" aria-label="Personnes choisies">
    <p class="mr-2 text-sm font-medium text-highlighted tabular-nums" role="status">{{ selection.size === 0 ? 'Coche des personnes' : `${plural(selection.size, 'personne choisie', 'personnes choisies')}` }}</p>
    <UButton color="neutral" variant="outline" :disabled="ids.length === 0" @click="toggleAll">{{ isAllChosen ? 'Tout décocher' : `Tout cocher (${formatNumber(ids.length)})` }}</UButton>
    <template v-for="{ label, icon, isMarked, choices } in menus" :key="label">
      <UPopover v-if="isMarked || choices.length > 0" :open="opened === label" :content="{ align: 'start' }" @update:open="opened = $event ? label : undefined">
        <UButton :color="isMarked ? 'primary' : 'neutral'" :variant="isMarked ? 'solid' : 'outline'" :icon="icon" trailing-icon="i-lucide-chevron-down" :disabled="choices.length === 0" :loading="isMarked && isBusy">{{ label }}</UButton>
        <template #content>
          <div class="w-64 p-1.5" role="group" :aria-label="label">
            <button
              v-for="{ field, ids: people } in choices" :key="field" type="button" :disabled="isBusy"
              class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2.5 text-left text-sm hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none"
              @click="mark(people, field, isMarked)"
            >
              <span class="text-default">{{ FIELD_LABELS[field] }}</span>
              <span class="text-muted tabular-nums">{{ plural(people.length, 'personne') }}</span>
            </button>
          </div>
        </template>
      </UPopover>
    </template>
    <UButton class="sm:ml-auto" color="neutral" variant="ghost" @click="$emit('close')">Terminer</UButton>
  </div>
</template>
