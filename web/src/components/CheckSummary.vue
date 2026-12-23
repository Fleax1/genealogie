<script setup lang="ts">
import { computed } from 'vue'
import { isImpossible } from '../../../core/checks.ts'
import { useChecks } from '../checks.ts'
import { plural } from '../trees.ts'

/** Incohérences, sur l'accueil d'un arbre : leur nombre, et de quoi les relire. */
const props = defineProps<{ treeId: number }>()
const { split } = useChecks(() => props.treeId)
const text = computed(() => {
  const open = split.value?.open ?? []
  const count = open.filter(({ rule }) => isImpossible(rule)).length
  const parts = [...(count > 0 ? [plural(count, 'point impossible', 'points impossibles')] : []), ...(open.length > count ? [plural(open.length - count, 'cas rare', 'cas rares')] : [])]
  return parts.length > 0 ? `${parts.join(' et ')} à vérifier.` : 'Aucune date ne se contredit pour l’instant.'
})
</script>

<template>
  <section v-if="split" aria-labelledby="checks-title" class="flex flex-wrap items-center justify-between gap-4 rounded-xl p-5 ring ring-default">
    <div class="min-w-0 flex-1 basis-64">
      <h2 id="checks-title" class="text-lg font-semibold text-highlighted">Incohérences</h2>
      <p class="text-muted">{{ text }}</p>
    </div>
    <UButton v-if="split.open.length > 0" icon="i-lucide-scan-search" :to="{ name: 'checks', params: { treeId } }">Vérifier un par un</UButton>
    <UButton v-else color="neutral" variant="subtle" icon="i-lucide-scan-search" :to="{ name: 'checks', params: { treeId } }">Voir les contrôles</UButton>
  </section>
</template>
