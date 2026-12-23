<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowReactive, useTemplateRef } from 'vue'
import { useEditing } from '../../data/editing.ts'
import { shrinkPhoto, UnreadableImage } from '../../ui/photo-image.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { messageOf, plural } from '../../data/trees.ts'

/** Choix des photos sur l'appareil, puis légendes et envoi. */
const props = defineProps<{ tree: LoadedTree; personId: number }>()
const emit = defineEmits<{ added: [count: number] }>()
const { addPhoto } = useEditing(() => props.tree.treeId)

interface Draft { key: number; url: string; blob: Blob; caption: string }
const input = useTemplateRef('input')
const drafts = ref<Draft[]>([])
const problems = shallowReactive<string[]>([])
const isPreparing = ref(false)
const isSaving = ref(false)
const isOpen = ref(false)
/** Personne qui reçoit les photos : la fiche peut changer derrière la fenêtre. */
let target = 0
let added = 0
let last = 0

const pick = () => input.value?.click()
defineExpose({ pick })

const fail = (error: unknown) => problems.push(error instanceof UnreadableImage ? error.message : messageOf(error))

async function prepare(event: Event) {
  const field = event.target as HTMLInputElement
  const files = [...(field.files ?? [])]
  // Pour pouvoir reprendre le même fichier ensuite.
  field.value = ''
  if (files.length === 0) return
  if (!isOpen.value) {
    clear()
    target = props.personId
    added = 0
  }
  problems.length = 0
  isOpen.value = isPreparing.value = true
  // L'une après l'autre : une photo de téléphone prend beaucoup de mémoire une fois ouverte.
  for (const file of files) {
    try {
      const blob = await shrinkPhoto(file)
      if (!isOpen.value) break
      drafts.value.push({ key: ++last, url: URL.createObjectURL(blob), blob, caption: '' })
    } catch (error) {
      fail(error)
    }
  }
  isPreparing.value = false
}
function discard(draft: Draft) {
  URL.revokeObjectURL(draft.url)
  drafts.value = drafts.value.filter(({ key }) => key !== draft.key)
}
function clear() {
  for (const { url } of drafts.value) URL.revokeObjectURL(url)
  drafts.value = []
}
onBeforeUnmount(clear)

function close() {
  isOpen.value = false
  if (added > 0) emit('added', added)
  added = 0
}
async function save() {
  if (isSaving.value) return
  isSaving.value = true
  problems.length = 0
  try {
    // Une photo envoyée quitte la liste : après une panne, seules les autres repartent.
    for (const draft of [...drafts.value]) {
      await addPhoto(target, draft.blob, draft.caption)
      added++
      discard(draft)
    }
    close()
  } catch (error) {
    fail(error)
  } finally {
    isSaving.value = false
  }
}
const title = computed(() => (drafts.value.length > 1 ? `Ajouter ${plural(drafts.value.length, 'photo', 'photos')}` : 'Ajouter une photo'))
</script>

<template>
  <input ref="input" type="file" accept="image/*" multiple class="hidden" aria-label="Choisir des photos" @change="prepare">
  <UModal :open="isOpen" :title="title" :dismissible="false" @update:open="!$event && !isSaving && close()">
    <template #body>
      <form id="photo-form" class="space-y-5" @submit.prevent="save">
        <ul v-if="drafts.length > 0" class="space-y-4">
          <li v-for="draft in drafts" :key="draft.key" class="flex items-start gap-4">
            <img :src="draft.url" alt="" class="size-24 shrink-0 rounded-md bg-elevated object-cover">
            <UFormField label="Légende" hint="Facultatif" class="min-w-0 flex-1">
              <UInput v-model="draft.caption" size="lg" class="w-full" placeholder="Qui, où, quand ?" />
            </UFormField>
            <UButton v-if="drafts.length > 1" color="neutral" variant="ghost" icon="i-lucide-x" aria-label="Ne pas ajouter cette photo" :disabled="isSaving" @click="discard(draft)" />
          </li>
        </ul>
        <p v-if="isPreparing" class="text-muted" role="status">Préparation des photos…</p>
        <UAlert v-for="problem in problems" :key="problem" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton class="mr-auto" color="neutral" variant="ghost" icon="i-lucide-image-plus" :disabled="isSaving || isPreparing" @click="pick">Choisir d’autres photos</UButton>
        <UButton color="neutral" variant="ghost" :disabled="isSaving" @click="close">Annuler</UButton>
        <UButton type="submit" form="photo-form" :loading="isSaving" :disabled="isPreparing || drafts.length === 0">Enregistrer</UButton>
      </div>
    </template>
  </UModal>
</template>
