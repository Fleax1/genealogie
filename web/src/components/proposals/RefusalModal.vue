<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, watch } from 'vue'
import { lineageOf, REFUSAL_MAX, type ProposalView } from '../../../../core/proposals/proposals.ts'
import { api } from '../../api.ts'
import { errorNotice } from '../../ui/notices.ts'
import { useTrees } from '../../data/trees.ts'

/** Refuse une proposition, avec un motif facultatif que Claude ou le proche relira. */
const props = defineProps<{ treeId: number; /** Toutes celles en attente. */ all: readonly ProposalView[] }>()
const target = defineModel<ProposalView | undefined>('target', { required: true })
const emit = defineEmits<{ done: [decided: number[]]; failed: []; closed: [] }>()
const { put } = useTrees()
const toast = useToast()

const reason = ref('')
const isWorking = ref(false)
/** Celles qui s'appuient dessus ne pourraient plus être validées. */
const others = computed(() => (target.value ? lineageOf(props.all, target.value.id).filter(({ id }) => id !== target.value!.id) : []))
const withOthers = ref(true)
watch(target, (next) => {
  if (!next) return
  reason.value = ''
  withOthers.value = true
})

async function refuse() {
  if (isWorking.value || !target.value) return
  isWorking.value = true
  try {
    const ids = [target.value, ...(withOthers.value ? others.value : [])].map(({ id }) => id)
    put(await api.refuseProposals(props.treeId, ids, reason.value))
    target.value = undefined
    toast.add({ title: ids.length > 1 ? `${ids.length} propositions refusées` : 'Proposition refusée', icon: 'i-lucide-x' })
    emit('done', ids)
  } catch (cause) {
    toast.add(errorNotice(cause))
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
        <UCheckbox v-if="others.length > 0" v-model="withOthers" :label="`Refuser aussi ${others.length === 1 ? 'celle qui s’appuie' : `les ${others.length} qui s’appuient`} dessus`" :description="`Sinon, ${others.length === 1 ? 'elle reste' : 'elles restent'} en attente, sans pouvoir être ${others.length === 1 ? 'validée' : 'validées'}.`" />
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
