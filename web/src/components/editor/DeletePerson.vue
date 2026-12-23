<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { displayName, ofPerson } from '../../../../core/text/names.ts'
import { useEditing } from '../../data/editing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { messageOf } from '../../data/trees.ts'

const props = defineProps<{ tree: LoadedTree; personId: number; isRoot: boolean }>()
const isOpen = defineModel<boolean>('open', { required: true })
const router = useRouter()
const { relate } = useEditing(() => props.tree.treeId)
const error = ref('')
const isSaving = ref(false)
watch(isOpen, () => {
  error.value = ''
})

const name = computed(() => displayName(props.tree.personOf.get(props.personId)))
/** Les numéros Sosa partent de la racine : elle ne disparaît qu'avec la dernière fiche. */
const isLocked = computed(() => props.isRoot && props.tree.people.length > 1)

async function remove() {
  isSaving.value = true
  error.value = ''
  const isLast = props.tree.people.length === 1
  const { treeId } = props.tree
  try {
    await relate(props.tree, { kind: 'delete', personId: props.personId }, `${name.value}, fiche supprimée`)
    isOpen.value = false
    await router.replace({ name: isLast ? 'tree' : 'people', params: { treeId } })
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="isOpen" :title="isLocked ? 'C’est l’individu racine' : `Supprimer la fiche ${ofPerson(name)} ?`">
    <template #body>
      <p v-if="isLocked" class="text-default">Les numéros Sosa partent de cette personne. Choisis d’abord une autre racine, puis supprime cette fiche.</p>
      <p v-else class="text-default">
        Ses événements, ses notes, ses photos et ses liens de famille partent avec elle. Ses proches restent dans l’arbre. Tu pourras annuler depuis l’historique.
      </p>
      <UAlert v-if="error" class="mt-4" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="isOpen = false">{{ isLocked ? 'Fermer' : 'Garder' }}</UButton>
        <UButton v-if="!isLocked" color="error" :loading="isSaving" @click="remove">Supprimer la fiche</UButton>
      </div>
    </template>
  </UModal>
</template>
