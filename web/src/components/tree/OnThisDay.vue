<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import type { Ancestors } from '../../../../core/tree/ancestors.ts'
import { jdnToGregorian } from '../../../../core/dates/calendars.ts'
import { MONTHS } from '../../../../core/dates/date-format.ts'
import { eventLabel } from '../../../../core/text/labels.ts'
import { displayName } from '../../../../core/text/names.ts'
import { onThisDay, type DayEvent } from '../../../../core/views/on-this-day.ts'
import { today } from '../../data/missing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { plural } from '../../data/trees.ts'
import PersonDisc from '../person/PersonDisc.vue'

/** Accueil d'un arbre : ce qui est arrivé à un ancêtre à la date du jour. Rien ne s'affiche les autres jours. */
const props = defineProps<{ tree: LoadedTree; ancestors: Ancestors }>()
const SHOWN = 3

/** L'appli reste ouverte d'un jour à l'autre sur un téléphone : la date est relue quand elle revient à l'écran. */
const day = ref(today())
const refresh = () => (day.value = today())
document.addEventListener('visibilitychange', refresh)
onScopeDispose(() => document.removeEventListener('visibilitychange', refresh))

const isOpen = ref(false)
const events = computed(() => onThisDay(props.tree, props.ancestors, day.value))
const shown = computed(() => (isOpen.value ? events.value : events.value.slice(0, SHOWN)))
const others = computed(() => events.value.length - shown.value.length)

const monthDay = computed(() => {
  const { month, day: rank } = jdnToGregorian(day.value)
  return `${rank === 1 ? '1er' : rank} ${MONTHS.GREGORIAN[month - 1]}`
})
const namesOf = ({ personIds }: DayEvent) => personIds.map((id) => displayName(props.tree.personOf.get(id))).join(' et ')
const textOf = ({ tag, year, years, isLeapDay }: DayEvent) => `${eventLabel(tag)} ${isLeapDay ? 'le 29 février' : 'en'} ${year}, il y a ${plural(years, 'an')}`
</script>

<template>
  <section v-if="events.length > 0" aria-labelledby="day-title">
    <div class="mb-2.5 flex items-baseline justify-between gap-4">
      <h2 id="day-title" class="text-lg font-bold tracking-tight text-highlighted">Ce jour-là</h2>
      <p class="text-sm text-muted">{{ monthDay }}</p>
    </div>
    <div class="divide-y divide-default rounded-xl bg-default ring ring-default">
      <ul class="divide-y divide-default" aria-label="Ce jour-là">
        <li v-for="one in shown" :key="`${one.tag}.${one.personIds.join('.')}.${one.year}`">
          <RouterLink :to="{ name: 'person', params: { treeId: tree.treeId, personId: one.personIds[0] } }" class="group flex min-h-15 items-center gap-3 px-3.5 py-2 focus-visible:outline-2 focus-visible:outline-primary">
            <svg class="size-9 shrink-0" viewBox="0 0 44 44" aria-hidden="true"><PersonDisc :person="tree.personOf.get(one.personIds[0]!)" :sex="tree.personOf.get(one.personIds[0]!)?.sex" :cx="22" :cy="22" :r="22" /></svg>
            <span class="min-w-0 flex-1">
              <span class="block font-semibold break-words text-highlighted group-hover:text-primary">{{ namesOf(one) }}</span>
              <span class="block text-sm text-muted tabular-nums">{{ textOf(one) }}</span>
            </span>
            <UIcon name="i-lucide-chevron-right" class="size-4.5 shrink-0 text-dimmed" />
          </RouterLink>
        </li>
      </ul>
      <UButton v-if="others > 0" class="h-11 w-full justify-center rounded-t-none" color="neutral" variant="ghost" @click="isOpen = true">{{ others === 1 ? 'Voir l’autre événement' : `Voir les ${others} autres` }}</UButton>
    </div>
  </section>
</template>
