<script setup lang="ts">
import type { CompactPerson } from '../../../core/compact.ts'
import { displayName } from '../../../core/names.ts'
import PersonDisc from './PersonDisc.vue'

/** Personne choisie dans un arbre : à droite sur ordinateur, en bas sur téléphone. */
defineProps<{ treeId: number; person: CompactPerson; relation?: string | undefined; sosa?: string | undefined; gaps?: string[]; color?: string | undefined; canLink?: boolean }>()
defineEmits<{ close: []; link: [] }>()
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
        <p v-if="sosa" class="mt-1 text-sm font-medium text-primary tabular-nums">{{ sosa }}</p>
      </div>
    </div>
    <p v-if="gaps?.length" class="mt-3 text-sm text-muted"><span class="font-medium text-warning">Manque</span> : {{ gaps.join(', ').toLowerCase() }}</p>
    <slot name="note" />
    <div class="mt-4 flex gap-2">
      <UButton class="flex-1 justify-center whitespace-nowrap" size="lg" icon="i-lucide-user-round" :to="{ name: 'person', params: { treeId, personId: person.id } }">Ouvrir la fiche</UButton>
      <slot name="action" />
    </div>
    <UButton v-if="canLink" class="mt-2 w-full justify-center" size="lg" color="neutral" variant="ghost" icon="i-lucide-waypoints" @click="$emit('link')">Lien avec…</UButton>
    <UButton class="absolute top-2 right-2" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Fermer" @click="$emit('close')" />
  </aside>
</template>
