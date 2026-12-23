<script lang="ts">
const ROW = 52
const MARGIN = 8
/** Largeur minimale des colonnes, en rem : une date complète tient sans être coupée. */
const WIDTHS: Record<MissingField, number> = { birth: 10.5, marriage: 10.5, death: 10.5, places: 10, job: 8.5, father: 9, mother: 9, record: 7.5 }
/** Place dans le tableau, par arbre : revenir d'une fiche la retrouve. */
const scrolls = new Map<number, { top: number; left: number }>()
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { displayName } from '../../../../core/text/names.ts'
import { FIELD_LABELS, FIELD_STATES, STATE_LABELS, type FieldState, type MissingField, type Statuses } from '../../../../core/research/missing.ts'
import { statusDetail, type MissingFilter, type MissingSort, type StateCounts } from '../../../../core/research/missing-list.ts'
import { PERIOD_FIELDS, type PeriodField, type Periods } from '../../../../core/tree/periods.ts'
import { STATE_LOOKS } from '../../data/missing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { formatNumber } from '../../data/trees.ts'
import GapDetail from './GapDetail.vue'

/** Une ligne par personne. Seules les lignes proches de l'écran existent : le tableau reste fluide quelle que soit sa taille. */
const props = defineProps<{
  tree: LoadedTree
  ids: readonly number[]
  fields: readonly MissingField[]
  statusesOf: (id: number) => Statuses
  periodsOf: (id: number) => Periods
  counts: StateCounts
  /** Faux pour un invité en lecture. */
  canMark: boolean
  /** Personnes cochées. Absent : le tableau se lit, sans cases à cocher. */
  selection?: ReadonlySet<number> | undefined
}>()
const filter = defineModel<MissingFilter>('filter', { required: true })
const sort = defineModel<MissingSort>('sort', { required: true })
const emit = defineEmits<{ mark: [id: number, field: MissingField, isMarked: boolean]; toggle: [id: number] }>()

const total = computed(() => props.fields.reduce((sum, field) => sum + WIDTHS[field], 0))

const box = useTemplateRef('box')
const first = ref(0)
const visible = ref(30)
function look() {
  const { scrollTop: top, scrollLeft: left, clientHeight } = box.value!
  first.value = Math.max(0, Math.floor(top / ROW) - MARGIN)
  visible.value = Math.ceil(clientHeight / ROW) + 2 * MARGIN
  scrolls.set(props.tree.treeId, { top, left })
}
let observer: ResizeObserver | undefined
onMounted(() => {
  box.value!.scrollTo(scrolls.get(props.tree.treeId) ?? { top: 0 })
  look()
  observer = new ResizeObserver(look)
  observer.observe(box.value!)
})
onBeforeUnmount(() => observer?.disconnect())
// Un marquage garde la place ; un autre filtre ou un autre tri repart du début.
watch([filter, sort], () => box.value?.scrollTo({ top: 0 }), { deep: true })

const start = computed(() => Math.min(first.value, Math.max(0, props.ids.length - visible.value)))
const rows = computed(() =>
  props.ids.slice(start.value, start.value + visible.value).map((id, position) => {
    const person = props.tree.personOf.get(id)!
    return { id, rank: start.value + position, name: displayName(person), life: person.life, statuses: props.statusesOf(id), periods: props.periodsOf(id) }
  }))

const sortBy = (by: MissingSort['by']) => {
  sort.value = { by, isReversed: sort.value.by === by && !sort.value.isReversed }
}
const orderOf = (by: MissingSort['by']) => (sort.value.by !== by ? undefined : sort.value.isReversed ? 'descending' : 'ascending')
const sortIcon = (by: MissingSort['by']) => ({ ascending: 'i-lucide-arrow-down', descending: 'i-lucide-arrow-up' })[orderOf(by) ?? 'ascending']

function toggle(field: MissingField, state: FieldState) {
  const { [field]: states = [], ...others } = filter.value.states
  const next = states.includes(state) ? states.filter((one) => one !== state) : [...states, state]
  filter.value = { ...filter.value, states: next.length > 0 ? { ...others, [field]: next } : others }
}

const chosen = ref<{ id: number; field: MissingField; at: HTMLElement }>()
const chosenStatus = computed(() => chosen.value && props.statusesOf(chosen.value.id)[chosen.value.field])
const periodIn = (periods: Periods, field: MissingField) => (PERIOD_FIELDS.includes(field as PeriodField) ? periods[field as PeriodField] : undefined)
const chosenPeriod = computed(() => chosen.value && periodIn(props.periodsOf(chosen.value.id), chosen.value.field))
const choose = (id: number, field: MissingField, event: MouseEvent) => {
  chosen.value = { id, field, at: event.currentTarget as HTMLElement }
}
function mark(isMarked: boolean) {
  if (chosen.value) emit('mark', chosen.value.id, chosen.value.field, isMarked)
  chosen.value = undefined
}
const labelOf = (field: MissingField, statuses: Statuses) => {
  const status = statuses[field]
  return [`${FIELD_LABELS[field]} : ${STATE_LABELS[status.state].toLowerCase()}`, status.text, statusDetail(status)].filter(Boolean).join(', ')
}
/** Texte court d'une case. L'icône et le détail disent le reste. */
const textOf = (field: MissingField, statuses: Statuses) => {
  const { state, text, note } = statuses[field]
  return text ?? (state === 'none' && field === 'marriage' && note === 'Aucune union connue' ? 'Aucune union' : STATE_LABELS[state])
}
</script>

<template>
  <div ref="box" class="min-h-0 flex-1 overflow-auto overscroll-contain" tabindex="0" role="region" aria-label="Tableau des informations manquantes" @scroll.passive="look">
    <table class="w-full table-fixed border-separate border-spacing-0 text-sm" :aria-rowcount="ids.length + 1" :style="{ minWidth: `calc(var(--name) + ${total}rem)` }">
      <colgroup>
        <col class="w-(--name)">
        <col v-for="field in fields" :key="field" :style="{ width: `${WIDTHS[field]}rem` }">
      </colgroup>
      <thead class="sticky top-0 z-[2]">
        <tr aria-rowindex="1">
          <th scope="col" class="sticky left-0 z-[1] border-b border-default bg-elevated px-3 py-2 sm:pl-6 text-left font-medium" :aria-sort="orderOf('name')">
            <button type="button" class="flex cursor-pointer items-center gap-1 rounded-sm text-highlighted hover:text-primary" @click="sortBy('name')">
              Personne <UIcon v-if="orderOf('name')" :name="sortIcon('name')" class="size-3.5" />
            </button>
          </th>
          <th v-for="field in fields" :key="field" scope="col" class="border-b border-default bg-elevated py-2 pr-1 pl-3 text-left font-medium" :aria-sort="orderOf(field)">
            <div class="flex items-center justify-between gap-1">
              <div class="min-w-0">
                <button type="button" class="flex cursor-pointer items-center gap-1 rounded-sm text-highlighted hover:text-primary" @click="sortBy(field)">
                  {{ FIELD_LABELS[field] }} <UIcon v-if="orderOf(field)" :name="sortIcon(field)" class="size-3.5" />
                </button>
                <p class="text-xs font-normal whitespace-nowrap text-muted tabular-nums">{{ formatNumber(counts[field].missing) }} {{ counts[field].missing < 2 ? 'manque' : 'manques' }}</p>
              </div>
              <UPopover :content="{ align: 'end' }">
                <UButton
                  size="sm" :color="filter.states[field] ? 'primary' : 'neutral'" :variant="filter.states[field] ? 'soft' : 'ghost'" icon="i-lucide-list-filter"
                  :aria-label="`Filtrer : ${FIELD_LABELS[field]}`" :title="`Filtrer : ${FIELD_LABELS[field]}`"
                />
                <template #content>
                  <div class="w-56 p-1.5" role="group" :aria-label="`États : ${FIELD_LABELS[field]}`">
                    <button
                      v-for="state in FIELD_STATES" :key="state" type="button" role="checkbox" :aria-checked="filter.states[field]?.includes(state) ?? false"
                      class="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none"
                      @click="toggle(field, state)"
                    >
                      <UIcon :name="STATE_LOOKS[state].icon" class="size-4" :class="STATE_LOOKS[state].color" />
                      <span class="flex-1 text-default">{{ STATE_LABELS[state] }}</span>
                      <span class="text-muted tabular-nums">{{ formatNumber(counts[field][state]) }}</span>
                      <UIcon name="i-lucide-check" class="size-4 text-primary" :class="!filter.states[field]?.includes(state) && 'invisible'" />
                    </button>
                  </div>
                </template>
              </UPopover>
            </div>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="start > 0" aria-hidden="true"><td :colspan="fields.length + 1" class="p-0" :style="{ height: `${start * ROW}px` }" /></tr>
        <tr v-for="{ id, rank, name, life, statuses, periods } in rows" :key="id" class="group h-13" :aria-rowindex="rank + 2">
          <th scope="row" class="sticky left-0 z-[1] h-13 border-b border-default bg-default p-0 text-left font-normal group-hover:bg-muted">
            <label v-if="selection" class="flex h-full cursor-pointer items-center gap-3 px-3 sm:pl-6 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-primary" :title="name">
              <input type="checkbox" class="size-4 shrink-0 cursor-pointer accent-primary outline-none" :checked="selection.has(id)" :aria-label="name" @change="$emit('toggle', id)">
              <span class="min-w-0">
                <span class="block truncate font-medium text-highlighted">{{ name }}</span>
                <span class="block truncate text-xs text-muted tabular-nums">{{ life }}</span>
              </span>
            </label>
            <RouterLink v-else :to="{ name: 'person', params: { treeId: tree.treeId, personId: id } }" class="flex h-full flex-col justify-center px-3 sm:pl-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" :title="name">
              <span class="truncate font-medium text-highlighted group-hover:text-primary">{{ name }}</span>
              <span class="truncate text-xs text-muted tabular-nums">{{ life }}</span>
            </RouterLink>
          </th>
          <td v-for="field in fields" :key="field" class="h-13 border-b border-default p-0 group-hover:bg-muted">
            <button
              type="button" class="flex h-full w-full cursor-pointer items-center gap-2 px-3 text-left hover:bg-accented/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              :class="statuses[field].state === 'missing' && 'bg-error/6'" :data-state="statuses[field].state" :aria-label="labelOf(field, statuses)"
              :aria-description="periodIn(periods, field) && `Période probable : ${periodIn(periods, field)!.text}`" @click="choose(id, field, $event)"
            >
              <UIcon :name="STATE_LOOKS[statuses[field].state].icon" class="size-4 shrink-0" :class="STATE_LOOKS[statuses[field].state].color" />
              <span class="min-w-0">
                <span class="block truncate" :class="['none', 'ignored'].includes(statuses[field].state) ? 'text-dimmed' : 'text-default'">{{ textOf(field, statuses) }}</span>
                <span v-if="periodIn(periods, field)" class="block truncate text-xs text-muted tabular-nums" data-testid="period">{{ [periodIn(periods, field)!.text, statuses[field].via].filter(Boolean).join(' · ') }}</span>
                <span v-else-if="statuses[field].via" class="block truncate text-xs text-muted">{{ statuses[field].via }}</span>
              </span>
            </button>
          </td>
        </tr>
        <tr v-if="start + rows.length < ids.length" aria-hidden="true"><td :colspan="fields.length + 1" class="p-0" :style="{ height: `${(ids.length - start - rows.length) * ROW}px` }" /></tr>
      </tbody>
    </table>

    <UPopover :open="chosen !== undefined" :reference="chosen?.at" :content="{ align: 'start' }" @update:open="!$event && (chosen = undefined)">
      <template #content>
        <GapDetail
          v-if="chosen && chosenStatus" :tree="tree" :field="chosen.field" :status="chosenStatus" :period="chosenPeriod"
          :name="displayName(tree.personOf.get(chosen.id))" :can-mark="canMark" @mark="mark"
        />
      </template>
    </UPopover>
  </div>
</template>
