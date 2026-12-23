<script setup lang="ts">
import { computed } from 'vue'
import type { CompactPerson } from '../../../../core/tree/compact.ts'
import { isDraftId } from '../../../../core/tree/drafts.ts'
import { displayName } from '../../../../core/text/names.ts'
import { plural } from '../../data/trees.ts'
import PersonDisc from './PersonDisc.vue'

/** Personne choisie dans un arbre : à droite sur ordinateur, en bas sur téléphone. */
const props = defineProps<{ treeId: number; person: CompactPerson; relation?: string | undefined; sosa?: string | undefined; gaps?: string[]; color?: string | undefined; canLink?: boolean; number?: string | undefined; hasDescent?: boolean; /** Propositions en attente sur elle. */ waiting?: number }>()
defineEmits<{ close: []; link: []; proposals: [] }>()
/** Seulement proposée : elle n'a pas de fiche. Un proche peut encore lui ajouter quelqu'un. */
const isDraft = computed(() => isDraftId(props.person.id))
</script>

<template>
  <aside class="tree-float absolute inset-x-3 bottom-3 z-[1] p-4 sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:w-88" aria-label="Personne choisie" aria-live="polite">
    <div class="flex items-start gap-3 pr-9">
      <svg class="size-14 shrink-0" viewBox="0 0 56 56" aria-hidden="true"><PersonDisc :person="person" :sex="person.sex" :cx="28" :cy="28" :r="28" /></svg>
      <div class="min-w-0">
        <p v-if="relation" class="flex items-center gap-1.5 text-xs font-medium text-muted">
          <span v-if="color" class="h-3 w-1.5 rounded-full" :style="{ background: color }" />{{ relation }}
        </p>
        <h2 class="text-lg leading-tight font-semibold break-words text-highlighted">{{ displayName(person) }}</h2>
        <p v-if="person.life" class="text-sm text-muted tabular-nums">{{ person.life }}</p>
        <p v-if="number" class="mt-1 text-sm font-medium break-words text-primary tabular-nums">{{ number }}</p>
        <p v-if="sosa" class="mt-1 text-sm font-medium text-primary tabular-nums">{{ sosa }}</p>
      </div>
    </div>
    <p v-if="gaps?.length" class="mt-3 text-sm text-muted"><span class="font-medium text-warning">Manque</span> : {{ gaps.join(', ').toLowerCase() }}</p>
    <slot name="note" />
    <template v-if="isDraft">
      <p class="mt-3 text-sm text-default">Cette personne est seulement proposée : elle n’est pas encore dans l’arbre.</p>
      <UButton class="mt-4 w-full justify-center" size="lg" icon="i-lucide-square-dashed" @click="$emit('proposals')">Voir la proposition</UButton>
    </template>
    <UButton v-else-if="waiting" class="mt-3 w-full justify-center" size="lg" color="neutral" variant="subtle" icon="i-lucide-square-dashed" @click="$emit('proposals')">{{ plural(waiting, 'proposition') }}</UButton>
    <div v-if="!isDraft" class="mt-4 flex gap-2">
      <UButton class="flex-1 justify-center whitespace-nowrap" size="lg" icon="i-lucide-user-round" :to="{ name: 'person', params: { treeId, personId: person.id } }">Ouvrir la fiche</UButton>
      <slot name="action" />
    </div>
    <div v-if="!isDraft && (canLink || hasDescent)" class="mt-2 flex gap-2">
      <UButton v-if="canLink" class="flex-1 justify-center whitespace-nowrap" size="lg" color="neutral" variant="ghost" icon="i-lucide-waypoints" @click="$emit('link')">Lien avec…</UButton>
      <UButton v-if="hasDescent" class="flex-1 justify-center whitespace-nowrap" size="lg" color="neutral" variant="ghost" icon="i-lucide-list-tree" :to="{ name: 'descent', params: { treeId, personId: person.id } }">Sa descendance</UButton>
    </div>
    <div v-if="$slots.add" class="mt-2"><slot name="add" /></div>
    <UButton class="absolute top-2 right-2" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Fermer" @click="$emit('close')" />
  </aside>
</template>
