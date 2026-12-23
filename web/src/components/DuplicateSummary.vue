<script setup lang="ts">
import { computed } from 'vue'
import { useDuplicates } from '../duplicates.ts'
import { plural } from '../trees.ts'

/** Accueil d'un arbre : combien de fiches sont peut-être en double. */
const props = defineProps<{ treeId: number }>()
const { split } = useDuplicates(() => props.treeId)
const text = computed(() => {
  const open = split.value?.open ?? []
  const likely = open.filter(({ isLikely }) => isLikely).length
  const parts = [...(likely > 0 ? [plural(likely, 'doublon probable', 'doublons probables')] : []), ...(open.length > likely ? [plural(open.length - likely, 'doublon possible', 'doublons possibles')] : [])]
  return parts.length > 0 ? `${parts.join(' et ')} à comparer.` : 'Aucune fiche ne semble être là deux fois.'
})
</script>

<template>
  <section v-if="split" aria-labelledby="duplicates-title" class="flex flex-wrap items-center justify-between gap-4 rounded-xl p-5 ring ring-default">
    <div class="min-w-0 flex-1 basis-64">
      <h2 id="duplicates-title" class="text-lg font-semibold text-highlighted">Doublons</h2>
      <p class="text-muted">{{ text }}</p>
    </div>
    <UButton v-if="split.open.length > 0" icon="i-lucide-merge" :to="{ name: 'duplicates', params: { treeId } }">Comparer un par un</UButton>
    <UButton v-else-if="split.distinct.length > 0" color="neutral" variant="subtle" :to="{ name: 'duplicates', params: { treeId }, query: { vue: 'differents' } }">Voir les paires écartées</UButton>
  </section>
</template>
