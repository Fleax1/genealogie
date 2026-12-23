<script setup lang="ts">
import { computed, ref } from 'vue'
import { previewRows, readingFor } from '../../../core/research.ts'
import { canEdit, canModify } from '../../../core/sharing.ts'
import { todayText, useJournal, type ReadingTarget } from '../journal.ts'
import { useResearch } from '../research.ts'
import { useTrees } from '../trees.ts'
import NextActItem from './NextActItem.vue'
import ReadingEditor from './ReadingEditor.vue'

/** Sur l'accueil d'un arbre : l'acte par où continuer. Toute la liste a sa page. */
const props = defineProps<{ treeId: number }>()
const { trees } = useTrees()
const access = computed(() => trees.value.find(({ id }) => id === props.treeId)?.access)
const { tree, front, setDropped } = useResearch(() => props.treeId)
const { isMine } = useJournal(() => props.treeId)
const target = ref<ReadingTarget>()
const first = computed(() => front.value && previewRows(front.value)[0])
</script>

<template>
  <section v-if="tree && first" aria-labelledby="research-title">
    <h2 id="research-title" class="mb-2.5 text-lg font-bold tracking-tight text-highlighted">Le prochain acte à trouver</h2>
    <div class="rounded-xl bg-default p-4 ring ring-default">
      <ul aria-label="Le prochain acte à trouver">
        <NextActItem
          :tree="tree" :row="first" is-narrow
          :can-enter="access !== undefined && canModify(access)" :can-drop="access !== undefined && canEdit(access)" :can-note="isMine"
          @drop="setDropped(first.id, first.wanted, true)" @note="target = { reading: readingFor($event, first.id, todayText()) }"
        />
      </ul>
      <div class="mt-4 flex flex-wrap gap-2 border-t border-default pt-4">
        <UButton v-if="isMine" class="h-11 flex-1 justify-center whitespace-nowrap" icon="i-lucide-globe" :to="{ name: 'roadmap', query: { depuis: treeId } }">Chercher en ligne</UButton>
        <UButton class="h-11 flex-1 justify-center whitespace-nowrap" color="neutral" variant="outline" icon="i-lucide-compass" :to="{ name: 'research', params: { treeId } }">Voir toute la liste</UButton>
      </div>
    </div>
    <ReadingEditor v-if="isMine" v-model:target="target" :tree="tree" />
  </section>
</template>
