<script setup lang="ts">
import { computed, ref } from 'vue'
import { lineageOf, type ProposalView } from '../../../../core/proposals/proposals.ts'
import { useEditing } from '../../data/editing.ts'
import { plural } from '../../data/trees.ts'

/** Un proche retire une de ses propositions, avec celles qui s'appuient dessus. */
const props = defineProps<{ treeId: number; /** Toutes ses propositions en attente. */ all: readonly ProposalView[] }>()
const target = defineModel<ProposalView | undefined>('target', { required: true })
const emit = defineEmits<{ done: [withdrawn: number[]]; closed: [] }>()
const { withdraw } = useEditing(() => props.treeId)
const isWorking = ref(false)
const lineage = computed(() => (target.value ? lineageOf(props.all, target.value.id) : []))

async function confirm() {
  if (isWorking.value || !target.value) return
  isWorking.value = true
  const ids = lineage.value.map(({ id }) => id)
  const isDone = await withdraw(ids)
  isWorking.value = false
  target.value = undefined
  emit('done', isDone ? ids : [])
}
</script>

<template>
  <UModal :open="target !== undefined" title="Retirer cette proposition ?" :description="target?.title" @update:open="!$event && (target = undefined)" @after:leave="emit('closed')">
    <template #body>
      <p class="text-default">Elle ne sera pas examinée. L’arbre ne change pas.<template v-if="lineage.length > 1"> {{ plural(lineage.length - 1, 'autre de tes propositions s’appuie', 'autres de tes propositions s’appuient') }} dessus et {{ lineage.length === 2 ? 'part' : 'partent' }} avec elle.</template></p>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="target = undefined">Garder</UButton>
        <UButton :loading="isWorking" @click="confirm">Retirer</UButton>
      </div>
    </template>
  </UModal>
</template>
