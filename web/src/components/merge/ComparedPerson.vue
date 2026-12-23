<script setup lang="ts">
import { computed } from 'vue'
import { relativesOf, type CompactPerson } from '../../../../core/tree/compact.ts'
import { displayName } from '../../../../core/text/names.ts'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import PersonDisc from '../person/PersonDisc.vue'
import PersonLink from '../person/PersonLink.vue'
import TreeDot from '../tree/TreeDot.vue'

/** Une des deux fiches à comparer : qui, et de quelle famille. Les mêmes lignes des deux côtés, même vides. */
const props = defineProps<{ tree: LoadedTree; person: CompactPerson; sosa: string; /** Son arbre, quand les deux fiches n'en ont pas le même. */ origin?: TreeSummary | undefined }>()
const lines = computed(() => {
  const { parents, unions } = relativesOf(props.tree, props.person.id)
  const nameOf = (people: readonly CompactPerson[]) => people.map(displayName).join(', ')
  return [
    ['Parents', nameOf(parents.flatMap(({ people }) => people))],
    ['Conjoint', nameOf(unions.flatMap(({ partners }) => partners))],
    ['Enfants', nameOf(unions.flatMap(({ children }) => children))],
  ] as const
})
</script>

<template>
  <section class="rounded-xl bg-default p-4 ring ring-default" :aria-label="`Fiche ${person.id}`">
    <p v-if="origin" class="mb-3 flex items-center gap-2 text-sm font-medium text-default"><TreeDot :color="origin.color" /><span class="min-w-0 truncate">{{ origin.name }}</span></p>
    <div class="flex items-center gap-3">
      <svg class="size-12 shrink-0" viewBox="0 0 56 56" aria-hidden="true"><PersonDisc :person="person" :sex="person.sex" :cx="28" :cy="28" :r="28" /></svg>
      <div class="min-w-0">
        <p class="break-words"><PersonLink :tree="tree" :person-id="person.id" /></p>
        <p class="text-sm text-muted tabular-nums">{{ [person.life, sosa].filter(Boolean).join(' · ') || 'Sans date' }}</p>
      </div>
    </div>
    <dl class="mt-3 space-y-1 text-sm sm:space-y-1.5">
      <div v-for="[label, text] in lines" :key="label" class="flex gap-3">
        <dt class="w-16 shrink-0 text-muted">{{ label }}</dt>
        <dd class="line-clamp-2 min-w-0 break-words" :class="text ? 'text-default' : 'text-muted'" :title="text">{{ text || 'Aucun connu' }}</dd>
      </div>
    </dl>
  </section>
</template>
