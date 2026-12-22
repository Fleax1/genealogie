<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { APP_NAME } from '../../../core/app.ts'
import { displayName } from '../../../core/names.ts'
import MissingTree from '../components/MissingTree.vue'
import PersonSheet from '../components/PersonSheet.vue'
import TreeDot from '../components/TreeDot.vue'
import { useTreeData } from '../tree-data.ts'
import { useTrees } from '../trees.ts'

const { trees } = useTrees()
const route = useRoute()
const treeId = Number(route.params.treeId)
/** Garde la dernière fiche pendant que la page change. */
const personId = computed<number>((previous) => (route.name === 'person' ? Number(route.params.personId) : (previous ?? 0)))
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const { tree, error, reload } = useTreeData(() => treeId)
const person = computed(() => tree.value?.personOf.get(personId.value))
const isRoot = computed(() => summary.value?.root?.id === personId.value)

watchEffect(() => {
  if (route.name === 'person' && person.value) document.title = `${displayName(person.value)} · ${APP_NAME}`
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-8 py-8 sm:py-10">
    <RouterLink :to="{ name: 'tree', params: { treeId } }" class="inline-flex items-center gap-2 rounded-sm text-sm text-muted hover:text-default">
      <UIcon name="i-lucide-arrow-left" class="size-4" /> <TreeDot :color="summary.color" /> {{ summary.name }}
    </RouterLink>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <template v-else-if="tree && person">
      <header>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 class="min-w-0 text-3xl font-semibold tracking-tight text-balance break-words text-highlighted sm:text-4xl">{{ displayName(person) }}</h1>
          <UBadge v-if="isRoot" variant="subtle">Individu racine</UBadge>
        </div>
        <p v-if="person.life" class="mt-1 text-lg text-muted tabular-nums">{{ person.life }}</p>
      </header>
      <PersonSheet :tree="tree" :person-id="personId" />
    </template>
    <div v-else-if="tree || !summary.import" class="py-8 text-center">
      <h1 class="text-2xl font-semibold text-highlighted">Cette personne n’est pas dans l’arbre</h1>
      <p class="mt-2 text-muted">Elle a pu disparaître avec un nouvel import.</p>
    </div>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">Chargement de l’arbre…</p>
  </UContainer>
</template>
