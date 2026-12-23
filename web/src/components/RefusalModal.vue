<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { ref, watch } from 'vue'
import { REFUSAL_MAX, type ProposalView } from '../../../core/proposals.ts'
import { api } from '../api.ts'
import { messageOf, plural, useTrees } from '../trees.ts'

/** Refuse une proposition, avec un motif facultatif que Claude ou le proche relira. */
const props = defineProps<{ treeId: number }>()
const target = defineModel<ProposalView | undefined>('target', { required: true })
const emit = defineEmits<{ done: [decided: number[]]; failed: []; closed: [] }>()
const { put } = useTrees()
const toast = useToast()

const reason = ref('')
const isWorking = ref(false)
watch(target, (next) => {
  if (next) reason.value = ''
})

async function refuse() {
  if (isWorking.value || !target.value) return
  isWorking.value = true
  try {
    const { id } = target.value
    put(await api.refuseProposals(props.treeId, [id], reason.value))
    target.value = undefined
    toast.add({ title: 'Proposition refusée', icon: 'i-lucide-x' })
    emit('done', [id])
  } catch (cause) {
    toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
    emit('failed')
  } finally {
    isWorking.value = false
  }
}
</script>

<template>
  <UModal :open="target !== undefined" title="Refuser cette proposition ?" :description="target?.title" @update:open="!$event && (target = undefined)" @after:leave="emit('closed')">
    <template #body>
      <form id="refusal-form" class="space-y-4" @submit.prevent="refuse">
        <UFormField label="Motif" hint="Facultatif" :help="target?.from === 'contributor' ? 'La personne qui l’a proposée le lira.' : 'Claude le relira, pour ne pas la proposer de nouveau.'">
          <UTextarea v-model="reason" size="lg" class="w-full" :rows="3" autoresize :maxlength="REFUSAL_MAX" autofocus @keydown.enter.ctrl.prevent="refuse" @keydown.enter.meta.prevent="refuse" />
        </UFormField>
        <p v-if="target && target.neededBy > 0" class="text-sm text-default">{{ plural(target.neededBy, 'autre proposition s’appuie', 'autres propositions s’appuient') }} dessus : {{ target.neededBy === 1 ? 'elle restera' : 'elles resteront' }} en attente, sans pouvoir être {{ target.neededBy === 1 ? 'validée' : 'validées' }}.</p>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
        <UButton type="submit" form="refusal-form" :loading="isWorking">Refuser</UButton>
      </div>
    </template>
  </UModal>
</template>
