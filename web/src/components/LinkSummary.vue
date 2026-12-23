<script setup lang="ts">
import { computed } from 'vue'
import { useLinks } from '../same-person.ts'
import { plural } from '../trees.ts'

/** Accueil d'un arbre : ses liens avec les autres. Les autres arbres ne sont lus qu'à l'ouverture de la comparaison. */
const props = defineProps<{ treeId: number }>()
const { links, others } = useLinks(() => props.treeId)
const count = computed(() => new Set(links.value?.same.map(({ personId }) => personId)).size)
</script>

<template>
  <section v-if="links && others.length > 0" aria-labelledby="links-title" class="flex flex-wrap items-center justify-between gap-4 rounded-xl p-5 ring ring-default">
    <div class="min-w-0 flex-1 basis-64">
      <h2 id="links-title" class="text-lg font-semibold text-highlighted">Tes autres arbres</h2>
      <p class="text-muted">{{ count > 0 ? `${plural(count, 'personne reliée', 'personnes reliées')} à un autre arbre.` : 'Relie les personnes qui sont aussi dans un autre de tes arbres.' }}</p>
    </div>
    <UButton icon="i-lucide-link-2" :to="{ name: 'same-person', params: { treeId } }">Comparer mes arbres</UButton>
  </section>
</template>
