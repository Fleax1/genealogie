<script setup lang="ts">
import { ref, watch } from 'vue'
import { TREE_COLORS, TREE_NAME_MAX, type TreeColor, type TreeSummary } from '../../../../core/tree/trees.ts'
import { api } from '../../api.ts'
import { messageOf, useTrees } from '../../data/trees.ts'
import TreeDot from './TreeDot.vue'

/** Crée un arbre, ou modifie celui qui est donné. */
const props = defineProps<{ tree?: TreeSummary }>()
const emit = defineEmits<{ saved: [tree: TreeSummary] }>()
const isOpen = defineModel<boolean>('open', { required: true })

const { trees, put } = useTrees()
const name = ref('')
const color = ref<TreeColor>('teal')
const error = ref('')
const isSaving = ref(false)

const COLOR_LABELS: Record<TreeColor, string> = {
  teal: 'Turquoise', blue: 'Bleu', violet: 'Violet', pink: 'Rose', red: 'Rouge', orange: 'Orange', green: 'Vert', stone: 'Gris',
}

watch(isOpen, (open) => {
  if (!open) return
  error.value = ''
  name.value = props.tree?.name ?? ''
  // Une couleur encore libre, pour distinguer les arbres d'un coup d'œil.
  const used = new Set(trees.value.map((tree) => tree.color))
  color.value = props.tree?.color ?? TREE_COLORS.find((one) => !used.has(one)) ?? 'teal'
}, { immediate: true })

async function save() {
  if (name.value.trim() === '') {
    error.value = 'Donne un nom à l’arbre.'
    return
  }
  isSaving.value = true
  try {
    const input = { name: name.value, color: color.value }
    const tree = props.tree ? await api.updateTree(props.tree.id, input) : await api.createTree(input)
    put(tree)
    isOpen.value = false
    emit('saved', tree)
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="isOpen"
    :title="tree ? 'Modifier l’arbre' : 'Nouvel arbre'"
    :description="tree ? 'Son nom et sa couleur sont affichés sur tous les écrans.' : 'À l’étape suivante, tu importeras un fichier GEDCOM ou tu commenceras par une personne.'"
  >
    <template #body>
      <form id="tree-form" class="space-y-6" @submit.prevent="save">
        <UFormField label="Nom" :error="error || false">
          <UInput v-model="name" autofocus size="lg" class="w-full" :maxlength="TREE_NAME_MAX" autocomplete="off" />
        </UFormField>
        <fieldset>
          <legend class="mb-2 text-sm font-medium text-default">Couleur</legend>
          <div class="flex flex-wrap gap-2">
            <label
              v-for="one in TREE_COLORS"
              :key="one"
              :title="COLOR_LABELS[one]"
              class="relative grid size-10 cursor-pointer place-items-center rounded-full ring-1 ring-default has-checked:ring-2 has-checked:ring-inverted has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
            >
              <input v-model="color" type="radio" name="color" :value="one" class="sr-only" :aria-label="COLOR_LABELS[one]">
              <TreeDot :color="one" class="size-6!" />
            </label>
          </div>
        </fieldset>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="isOpen = false">Annuler</UButton>
        <UButton type="submit" form="tree-form" :loading="isSaving">{{ tree ? 'Enregistrer' : 'Créer l’arbre' }}</UButton>
      </div>
    </template>
  </UModal>
</template>
