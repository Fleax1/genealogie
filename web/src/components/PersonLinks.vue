<script setup lang="ts">
import { computed } from 'vue'
import { useLinks } from '../same-person.ts'
import { useTrees } from '../trees.ts'
import TreeDot from './TreeDot.vue'

/** La même personne dans d'autres arbres. Chaque fiche garde ses données. Seul le propriétaire des deux arbres peut délier. */
const props = defineProps<{ treeId: number; personId: number }>()
const { trees } = useTrees()
const { links, others, setState } = useLinks(() => props.treeId)
const own = computed(() => links.value?.same.flatMap(({ personId, other }) => {
  const tree = trees.value.find(({ id }) => id === other.treeId)
  return personId === props.personId && tree ? [{ other, tree }] : []
}) ?? [])
</script>

<template>
  <section v-if="own.length > 0" aria-label="Dans d’autres arbres">
    <h3 class="mb-3 text-lg font-semibold text-highlighted">Dans d’autres arbres</h3>
    <ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="{ other, tree } in own" :key="other.id" class="flex items-center gap-1 rounded-lg bg-default pr-1 ring ring-default">
        <RouterLink :to="{ name: 'person', params: { treeId: other.treeId, personId: other.id } }" class="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-4 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary">
          <TreeDot :color="tree.color" />
          <span class="min-w-0">
            <span class="block truncate text-sm text-muted">{{ tree.name }}</span>
            <span class="block truncate font-medium text-highlighted">{{ other.name }}{{ ' ' }}<span class="font-normal text-muted tabular-nums">{{ other.life }}</span></span>
          </span>
        </RouterLink>
        <UButton v-if="others.some(({ id }) => id === other.treeId)" color="neutral" variant="ghost" icon="i-lucide-unlink" :aria-label="`Délier de « ${tree.name} »`" title="Délier" @click="setState(personId, other, null)" />
      </li>
    </ul>
  </section>
</template>
