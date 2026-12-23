<script setup lang="ts">
import { computed } from 'vue'
import { READING_RESULT_LABELS, readingTitle, type Reading } from '../../../../core/research/journal.ts'
import type { NextAct } from '../../../../core/research/research.ts'
import { readingDate } from '../../data/journal.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import PeriodClues from './PeriodClues.vue'
import PersonLink from '../person/PersonLink.vue'

/** Un acte à chercher : lequel, quand, où, et ce que le journal en dit déjà. */
const props = defineProps<{ tree: LoadedTree; act: NextAct }>()
const SHOWN_READINGS = 3
const readings = computed(() => (props.act.readings ?? []).slice(0, SHOWN_READINGS))
const others = computed(() => (props.act.otherReadings ?? []).slice(0, 1))
const known = (reading: Reading) => reading.personIds.filter((id) => props.tree.personOf.has(id)).slice(0, 3)
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
const textOf = (reading: Reading) => [lower(readingTitle(reading)), reading.views && `vues ${reading.views}`].filter(Boolean).join(', ')
</script>

<template>
  <div class="min-w-0 text-sm">
    <p class="font-semibold text-highlighted">
      {{ act.label }}<template v-if="act.partnerId !== undefined"> avec <PersonLink :tree="tree" :person-id="act.partnerId" /></template>
    </p>
    <p v-if="act.when" class="mt-0.5 flex items-start gap-1.5 text-default">
      <UIcon name="i-lucide-calendar" class="mt-0.5 size-4 shrink-0 text-muted" />
      <UPopover v-if="act.period" :content="{ align: 'start' }">
        <button type="button" class="cursor-pointer rounded-sm text-left underline decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary" :aria-label="`${act.when} : pourquoi cette période ?`">{{ act.when }}</button>
        <template #content><div class="w-72 p-4" role="group" aria-label="Période probable"><PeriodClues :tree="tree" :period="act.period" /></div></template>
      </UPopover>
      <template v-else>{{ act.when }}</template>
    </p>
    <p v-if="act.where || act.hint" class="mt-0.5 flex items-start gap-1.5 text-default">
      <UIcon name="i-lucide-map-pin" class="mt-0.5 size-4 shrink-0 text-muted" />
      <span v-if="act.where" class="min-w-0 break-words">{{ act.where }}</span>
      <span v-else class="min-w-0 break-words">
        Lieu inconnu. {{ act.triedPlaces ? 'Essaie maintenant' : 'Commence par' }} {{ act.hint!.place }}
        <span class="text-muted">({{ act.hint!.label }}<template v-for="id in act.hint!.personIds" :key="id">{{ ' ' }}<PersonLink :tree="tree" :person-id="id" /></template>)</span>
      </span>
    </p>
    <p v-if="!act.when && !act.where && !act.hint && !act.triedPlaces" class="mt-0.5 text-muted">Ni date ni lieu connus pour l’instant.</p>
    <p v-if="act.triedPlaces" class="mt-0.5 text-muted">Déjà cherché sans succès : {{ act.triedPlaces.join(' ; ') }}.<template v-if="!act.hint"> L’appli n’a pas d’autre lieu à proposer.</template></p>
    <p v-if="act.isRecent" class="mt-1 text-muted">Moins de 75 ans : en France, cet acte se demande à la mairie.</p>
    <ul v-if="readings.length + others.length > 0" class="mt-1.5 space-y-1" aria-label="Dans ton journal">
      <li v-for="reading in readings" :key="reading.id" class="flex items-start gap-1.5 text-default">
        <UIcon name="i-lucide-notebook-pen" class="mt-0.5 size-4 shrink-0 text-primary" />
        <span class="min-w-0 break-words">{{ READING_RESULT_LABELS[reading.result] }} le {{ readingDate(reading.readOn) }} : {{ textOf(reading) }}.</span>
      </li>
      <li v-for="reading in others" :key="reading.id" class="flex items-start gap-1.5 text-muted">
        <UIcon name="i-lucide-notebook-pen" class="mt-0.5 size-4 shrink-0" />
        <span class="min-w-0 break-words">
          Tu connais ce registre, lu le {{ readingDate(reading.readOn) }}<template v-if="known(reading).length > 0"> en cherchant <template v-for="(id, rank) in known(reading)" :key="id">{{ rank > 0 ? ', ' : '' }}<PersonLink :tree="tree" :person-id="id" /></template></template> : {{ textOf(reading) }}.
        </span>
      </li>
    </ul>
    <p v-if="act.remaining" class="mt-1 font-medium text-default">Reste à lire : {{ act.remaining }}.</p>
  </div>
</template>
