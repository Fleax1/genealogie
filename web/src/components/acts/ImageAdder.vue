<script setup lang="ts">
import { onBeforeUnmount, ref, useTemplateRef } from 'vue'
import { MAX_ACT_IMAGES } from '../../../../core/edit/acts.ts'
import type { DraftImage } from '../../data/acts.ts'
import { shrinkAct, UnreadableImage } from '../../ui/photo-image.ts'
import { messageOf } from '../../data/trees.ts'

/** Images à joindre à un acte. Elles partent avec le reste de la saisie. */
const drafts = defineModel<DraftImage[]>({ required: true })
defineProps<{ disabled?: boolean }>()
const input = useTemplateRef('input')
const problems = ref<string[]>([])
const isPreparing = defineModel<boolean>('busy', { default: false })
let last = 0

async function prepare(event: Event) {
  const field = event.target as HTMLInputElement
  const files = [...(field.files ?? [])]
  field.value = ''
  problems.value = []
  isPreparing.value = files.length > 0
  for (const file of files) {
    if (drafts.value.length >= MAX_ACT_IMAGES) {
      problems.value.push(`Un envoi contient ${MAX_ACT_IMAGES} images au plus. Tu pourras ajouter les autres ensuite, avec « Modifier ».`)
      break
    }
    try {
      const blob = await shrinkAct(file)
      drafts.value = [...drafts.value, { key: ++last, url: URL.createObjectURL(blob), title: file.name, blob }]
    } catch (error) {
      problems.value.push(error instanceof UnreadableImage ? error.message : messageOf(error))
    }
  }
  isPreparing.value = false
}
function discard({ key, url }: DraftImage) {
  URL.revokeObjectURL(url)
  drafts.value = drafts.value.filter((one) => one.key !== key)
}
onBeforeUnmount(() => {
  for (const { url } of drafts.value) URL.revokeObjectURL(url)
})
</script>

<template>
  <div class="space-y-3">
    <input ref="input" type="file" accept="image/*" multiple class="hidden" aria-label="Choisir les images de l’acte" @change="prepare">
    <ul v-if="drafts.length > 0" class="flex flex-wrap gap-3">
      <li v-for="draft in drafts" :key="draft.key" class="relative">
        <img :src="draft.url" :alt="draft.title" class="size-20 rounded-md bg-elevated object-cover ring ring-default">
        <UButton class="absolute -top-2 -right-2 rounded-full" color="neutral" variant="solid" size="xs" icon="i-lucide-x" :aria-label="`Ne pas joindre ${draft.title}`" :disabled="disabled" @click="discard(draft)" />
      </li>
    </ul>
    <UButton color="neutral" variant="subtle" icon="i-lucide-image-plus" :loading="isPreparing" :disabled="disabled" @click="input?.click()">Joindre des images</UButton>
    <UAlert v-for="problem in problems" :key="problem" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
  </div>
</template>
