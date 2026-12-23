<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { ref, useTemplateRef } from 'vue'
import { api } from '../api.ts'
import { shrinkAct } from '../photo-image.ts'
import { messageOf } from '../trees.ts'

/** Joint soi-même l'image d'un acte à une source proposée, quand Claude n'a pas pu le faire. Elle n'entre dans l'arbre qu'avec elle. */
const props = defineProps<{ treeId: number; proposalId: number }>()
const emit = defineEmits<{ added: [] }>()
const input = useTemplateRef('input')
const toast = useToast()
const isSending = ref(false)

async function add(event: Event) {
  const field = event.target as HTMLInputElement
  const files = [...(field.files ?? [])]
  field.value = ''
  isSending.value = files.length > 0
  try {
    for (const file of files) await api.addProposalImage(props.treeId, props.proposalId, file.type === 'application/pdf' ? file : await shrinkAct(file))
  } catch (cause) {
    toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally {
    isSending.value = false
    if (files.length > 0) emit('added')
  }
}
</script>

<template>
  <span>
    <input ref="input" type="file" accept="image/*,application/pdf" multiple class="hidden" aria-label="Choisir l’image de l’acte" @change="add">
    <UButton color="neutral" variant="subtle" size="sm" icon="i-lucide-image-plus" :loading="isSending" @click="input?.click()">Ajouter l’image</UButton>
  </span>
</template>
