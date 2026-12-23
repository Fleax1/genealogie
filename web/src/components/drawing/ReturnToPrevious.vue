<script setup lang="ts">
import { ref } from 'vue'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import { api } from '../../api.ts'
import { formatDate, messageOf, plural, useTrees } from '../../data/trees.ts'

const props = defineProps<{ treeId: number; previous: NonNullable<TreeSummary['previous']> }>()
const emit = defineEmits<{ start: [] }>()
const { put } = useTrees()
const isOpen = ref(false)
const isWaiting = ref(false)
const error = ref('')

async function restore() {
  isWaiting.value = true
  error.value = ''
  try {
    const summary = await api.restoreImport(props.treeId)
    emit('start')
    isOpen.value = false
    put(summary)
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isWaiting.value = false
  }
}
</script>

<template>
  <section class="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-default p-5 ring ring-default" aria-labelledby="return-title">
    <div class="min-w-0 flex-1 basis-64">
      <h2 id="return-title" class="font-semibold text-highlighted">Le dernier import ne te convient pas ?</h2>
      <p class="mt-1 text-sm text-muted">L’arbre d’avant est gardé jusqu’au prochain import.</p>
    </div>
    <UButton color="neutral" variant="subtle" icon="i-lucide-undo-2" @click="isOpen = true">Revenir à l’état d’avant</UButton>
    <UModal v-model:open="isOpen" title="Revenir à l’arbre d’avant l’import ?">
      <template #body>
        <p class="text-default">
          L’arbre redevient exactement comme avant le dernier import<template v-if="previous.fileName">, avec le fichier {{ previous.fileName }} du {{ formatDate(previous.importedAt) }}</template>.
        </p>
        <p v-if="previous.edits > 0" class="mt-3 font-medium text-highlighted">{{ plural(previous.edits, 'changement fait', 'changements faits') }} depuis dans l’appli {{ previous.edits < 2 ? 'sera effacé' : 'seront effacés' }}.</p>
        <p class="mt-3 text-sm text-muted">Une copie de secours de la base est faite juste avant.</p>
        <UAlert v-if="error" class="mt-4" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="isOpen = false">Garder l’arbre actuel</UButton>
          <UButton :color="previous.edits > 0 ? 'error' : 'primary'" :loading="isWaiting" @click="restore">Revenir à l’état d’avant</UButton>
        </div>
      </template>
    </UModal>
  </section>
</template>
