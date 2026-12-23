<script setup lang="ts">
import { computed } from 'vue'
import { FRONT_PREVIEW } from '../../../core/research.ts'
import { canEdit, canModify } from '../../../core/sharing.ts'
import { useResearch } from '../research.ts'
import { plural, useTrees } from '../trees.ts'
import NextActItem from './NextActItem.vue'

/** Front de recherche, sur l'accueil d'un arbre : les premiers ancêtres à remonter. */
const props = defineProps<{ treeId: number }>()
const { trees } = useTrees()
const access = computed(() => trees.value.find(({ id }) => id === props.treeId)?.access)
const { tree, front, setDropped } = useResearch(() => props.treeId)
</script>

<template>
  <section v-if="tree && front" aria-labelledby="research-title" class="rounded-xl p-5 ring ring-default">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="min-w-0 flex-1 basis-64">
        <h2 id="research-title" class="text-lg font-semibold text-highlighted">Prochains actes à trouver</h2>
        <p class="text-muted">
          <template v-if="front.rows.length > 0">{{ plural(front.rows.length, 'ancêtre direct a', 'ancêtres directs ont') }} un parent inconnu. Voici par où continuer.</template>
          <template v-else>Aucun parent à chercher pour l’instant.</template>
        </p>
      </div>
      <UButton v-if="front.rows.length + front.dropped.length > 0" icon="i-lucide-compass" :to="{ name: 'research', params: { treeId } }">Voir toute la liste</UButton>
    </div>
    <ul v-if="front.rows.length > 0" class="mt-5 divide-y divide-default border-t border-default pt-4" aria-label="Prochains actes à trouver">
      <NextActItem
        v-for="row in front.rows.slice(0, FRONT_PREVIEW)" :key="row.id" :tree="tree" :row="row"
        :can-enter="access !== undefined && canModify(access)" :can-drop="access !== undefined && canEdit(access)" @drop="setDropped(row.id, row.wanted, true)"
      />
    </ul>
  </section>
</template>
