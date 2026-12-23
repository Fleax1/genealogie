<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { displayName, ofPerson } from '../../../../core/text/names.ts'
import { relationshipBetween, relationshipLabel, type Relationship } from '../../../../core/tree/relationship.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { plural } from '../../data/trees.ts'

/** Lien d'une personne avec l'individu racine, affiché d'office sur sa fiche. */
const props = defineProps<{ tree: LoadedTree; personId: number; rootId: number; sosa?: string | undefined }>()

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
  return label ? `${label} ${root.value}` : 'Lié par alliance à l’individu racine'
})
const others = computed(() => (found.value?.type === 'blood' ? found.value.links.length - 1 : 0))
</script>

<template>
  <!-- La ligne garde sa hauteur : le texte arrive sans déplacer la fiche. -->
  <p class="min-h-6" data-testid="root-link">
    <template v-if="text">
      <span v-if="found?.type === 'none'" class="text-muted">{{ text }}</span>
      <template v-else>
        <RouterLink :to="{ name: 'link', params: { treeId: tree.treeId, personId, otherId: rootId } }" class="rounded-sm font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-current">{{ text }}</RouterLink><span v-if="others > 0" class="text-muted"> et {{ plural(others, 'autre lien', 'autres liens') }}</span>
      </template>
    </template><span v-if="sosa" class="font-medium text-primary tabular-nums">{{ text ? ', ' : '' }}{{ sosa }}</span>
  </p>
</template>
