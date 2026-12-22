<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { displayName, ofPerson } from '../../../core/names.ts'
import { relationshipBetween, relationshipLabel, type Relationship } from '../../../core/relationship.ts'
import type { LoadedTree } from '../tree-data.ts'
import { plural } from '../trees.ts'

/** Lien d'une personne avec l'individu racine, affiché d'office sur sa fiche. */
const props = defineProps<{ tree: LoadedTree; personId: number; rootId: number }>()

/** Calculé juste après l'affichage : dans un très grand arbre, la fiche n'attend pas. */
const found = shallowRef<Relationship>()
watch([() => props.tree, () => props.personId, () => props.rootId], ([tree, personId, rootId], _, onCleanup) => {
  found.value = undefined
  let timer = 0
  const frame = requestAnimationFrame(() => {
    timer = window.setTimeout(() => (found.value = relationshipBetween(tree, personId, rootId)))
  })
  onCleanup(() => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  })
}, { immediate: true })

const root = computed(() => ofPerson(displayName(props.tree.personOf.get(props.rootId))))
const text = computed(() => {
  if (!found.value) return ''
  if (found.value.type === 'none') return 'Aucun lien connu avec l’individu racine'
  const label = relationshipLabel(props.tree, props.personId, found.value)
  return label ? `${label} ${root.value}, l’individu racine` : 'Lié par alliance à l’individu racine'
})
const others = computed(() => (found.value?.type === 'blood' ? found.value.links.length - 1 : 0))
</script>

<template>
  <!-- La ligne garde sa hauteur : le texte arrive sans déplacer la fiche. -->
  <p class="mt-2 flex min-h-6 items-start gap-2 text-default" data-testid="root-link">
    <template v-if="text">
      <UIcon name="i-lucide-waypoints" class="mt-1 size-4 shrink-0 text-muted" />
      <span v-if="found?.type === 'none'" class="text-muted">{{ text }}</span>
      <span v-else>
        <RouterLink :to="{ name: 'link', params: { treeId: tree.treeId, personId, otherId: rootId } }" class="rounded-sm underline decoration-(--ui-border-accented) underline-offset-4 hover:text-primary hover:decoration-current">{{ text }}</RouterLink>
        <span v-if="others > 0" class="text-muted"> et {{ plural(others, 'autre lien', 'autres liens') }}</span>
      </span>
    </template>
  </p>
</template>
