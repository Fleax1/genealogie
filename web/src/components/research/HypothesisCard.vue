<script setup lang="ts">
import { computed } from 'vue'
import { cluesFor, isFromClaude, SIDE_LABELS, SIDES, VERDICT_LABELS, type Case, type Clue, type Hypothesis, type Side, type Verdict } from '../../../../core/research/cases.ts'
import { hypothesisName } from '../../data/cases.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import ClueItem from './ClueItem.vue'
import PersonLink from '../person/PersonLink.vue'

/** Une hypothèse, avec les indices qui l'appuient et ceux qui la contredisent. */
const props = defineProps<{ tree: LoadedTree; one: Case; hypothesis: Hypothesis }>()
defineEmits<{ edit: []; judge: [verdict: Verdict]; add: [side: Side]; 'edit-clue': [clue: Clue] }>()
const COLORS: Record<Verdict, 'neutral' | 'success' | 'info'> = { open: 'info', kept: 'success', dropped: 'neutral' }
const sides = computed(() => SIDES.map((side) => ({ side, clues: cluesFor(props.one, props.hypothesis.id, side) })))
const isGone = computed(() => props.hypothesis.personId !== null && !props.tree.personOf.has(props.hypothesis.personId))
</script>

<template>
  <li class="rounded-xl p-5 ring" :class="hypothesis.verdict === 'kept' ? 'bg-success/5 ring-success/40' : 'ring-default'">
    <article :aria-label="hypothesisName(tree, hypothesis)" class="space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div class="min-w-0 flex-1 basis-64 space-y-1" :class="hypothesis.verdict === 'dropped' && 'opacity-60'">
          <h3 class="font-semibold break-words whitespace-pre-line text-highlighted">{{ hypothesisName(tree, hypothesis) }}</h3>
          <p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <UBadge :color="COLORS[hypothesis.verdict]" variant="subtle">{{ VERDICT_LABELS[hypothesis.verdict] }}</UBadge>
            <PersonLink v-if="hypothesis.personId !== null && !isGone" :tree="tree" :person-id="hypothesis.personId" />
            <span v-else-if="isGone && hypothesis.text" class="text-muted">Personne retirée de l’arbre</span>
            <span v-if="isFromClaude(hypothesis)" class="text-muted">Proposée par Claude</span>
          </p>
        </div>
        <div class="flex flex-wrap gap-1">
          <template v-if="hypothesis.verdict === 'open'">
            <UButton color="neutral" variant="subtle" icon="i-lucide-check" @click="$emit('judge', 'kept')">Retenir</UButton>
            <UButton color="neutral" variant="ghost" icon="i-lucide-x" @click="$emit('judge', 'dropped')">Écarter</UButton>
          </template>
          <UButton v-else color="neutral" variant="ghost" icon="i-lucide-undo-2" @click="$emit('judge', 'open')">Remettre à l’étude</UButton>
          <UButton color="neutral" variant="ghost" icon="i-lucide-pencil" aria-label="Modifier cette hypothèse" title="Modifier cette hypothèse" @click="$emit('edit')" />
        </div>
      </div>
      <div class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        <section v-for="{ side, clues } in sides" :key="side" :aria-label="SIDE_LABELS[side]" class="min-w-0 border-l-2 pl-3" :class="side === 'for' ? 'border-success' : 'border-error'">
          <div class="flex items-center justify-between gap-2">
            <h4 class="text-sm font-medium text-highlighted">{{ SIDE_LABELS[side] }} <span class="text-muted tabular-nums">{{ clues.length }}</span></h4>
            <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-plus" :aria-label="side === 'for' ? 'Ajouter un indice pour' : 'Ajouter un indice contre'" @click="$emit('add', side)">Indice</UButton>
          </div>
          <ul v-if="clues.length > 0" class="space-y-2"><ClueItem v-for="clue in clues" :key="clue.id" :tree-id="tree.treeId" :clue="clue" @edit="$emit('edit-clue', clue)" /></ul>
        </section>
      </div>
    </article>
  </li>
</template>
