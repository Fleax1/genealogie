<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import { useSession } from '../../data/session.ts'
import { STATUS_LABELS, useTrees } from '../../data/trees.ts'
import TreeDot from '../tree/TreeDot.vue'

const props = defineProps<{ active: TreeSummary | undefined }>()
const emit = defineEmits<{ create: [] }>()

const KEPT_SCREENS = ['import', 'people', 'family', 'ascent', 'wheel', 'descent']
const { trees, remember } = useTrees()
const { isOwner } = useSession()
const route = useRoute()
const router = useRouter()

/** Reste sur le même écran, s'il existe pour l'autre arbre. Une personne n'existe que dans son arbre : l'autre s'ouvre sur son accueil. */
function choose(tree: TreeSummary) {
  remember(tree.id)
  const name = KEPT_SCREENS.find((one) => one === route.name) ?? 'tree'
  return router.push({ name, params: { treeId: tree.id } })
}

/** Liste figée tant que le menu est ouvert : un arbre qui arrive décalerait les lignes, et le clic en choisirait un autre. */
const frozen = shallowRef<readonly TreeSummary[]>()
const items = computed(() => [
  (frozen.value ?? trees.value).map((tree) => ({
    label: tree.name,
    color: tree.color,
    note: tree.status === 'active' ? '' : STATUS_LABELS[tree.status],
    type: 'checkbox' as const,
    checked: tree.id === props.active?.id,
    onSelect: () => choose(tree),
  })),
  [
    { label: 'Tous les arbres', icon: 'i-lucide-layout-grid', onSelect: () => router.push({ name: 'home' }) },
    ...(isOwner.value ? [{ label: 'Nouvel arbre', icon: 'i-lucide-plus', onSelect: () => emit('create') }] : []),
  ],
])
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'start' }" :ui="{ content: 'min-w-60 max-w-[90vw]' }" @update:open="frozen = $event ? trees : undefined">
    <UButton color="neutral" variant="subtle" trailing-icon="i-lucide-chevrons-up-down" class="min-w-0" aria-label="Arbre actif">
      <TreeDot v-if="active" :color="active.color" />
      <span class="truncate" data-testid="active-tree">{{ active?.name ?? 'Choisir un arbre' }}</span>
    </UButton>
    <template #item-leading="{ item }">
      <TreeDot v-if="item.type === 'checkbox'" :color="item.color" class="mt-1" />
      <UIcon v-else :name="item.icon" class="size-5 text-dimmed" />
    </template>
    <template #item-label="{ item }">
      {{ item.label }}
      <span v-if="item.type === 'checkbox' && item.note" class="text-xs text-muted"> · {{ item.note }}</span>
    </template>
  </UDropdownMenu>
</template>
