<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, inject, reactive, ref, useTemplateRef, watch } from 'vue'
import type { EditableRecord } from '../../../../core/edit/edit.ts'
import type { Media, PersonDetails } from '../../../../core/tree/person-details.ts'
import { mediaUrl } from '../../api.ts'
import { useEditing, type PortraitTarget } from '../../data/editing.ts'
import { GALLERY, mediaKey } from '../../ui/media-viewer.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { errorNotice } from '../../ui/notices.ts'
import { messageOf } from '../../data/trees.ts'
import PhotoAdder from '../editor/PhotoAdder.vue'
import PortraitEditor from '../editor/PortraitEditor.vue'

/** Photos d'une personne, celles du fichier importé comprises. `record` est absent si l'utilisateur consulte seulement. */
const props = defineProps<{ tree: LoadedTree; personId: number; details: PersonDetails; photos: Media[]; record: EditableRecord | undefined }>()
const { open, broken } = inject(GALLERY, () => ({ open: () => {}, broken: reactive(new Set<string>()) }), true)
const { editPhotos } = useEditing(() => props.tree.treeId)
const adder = useTemplateRef('adder')
defineExpose({ add: () => adder.value?.pick() })

const hasPortrait = computed(() => props.tree.personOf.get(props.personId)?.portrait !== undefined)
const isPortrait = ({ recordId }: Media) => hasPortrait.value && props.details.portrait?.recordId === recordId

const framing = ref<PortraitTarget>()
function frame(image: Media) {
  if (props.record) framing.value = { record: props.record, image, crop: isPortrait(image) ? props.details.portrait?.crop : undefined }
}
/** Une première photo devient souvent le portrait : le cadrage s'ouvre dès que la fiche la connaît. */
const isAwaited = ref(false)
const onAdded = (count: number) => {
  isAwaited.value = count === 1 && !hasPortrait.value && !props.photos.some((photo) => photo.caption !== undefined)
}
watch(() => props.photos, (photos) => {
  const photo = photos.findLast(({ caption }) => caption !== undefined)
  if (!isAwaited.value || !photo) return
  isAwaited.value = false
  frame(photo)
})
watch(() => props.personId, () => {
  isAwaited.value = false
  framing.value = edited.value = undefined
})

const edited = ref<{ kind: 'caption' | 'remove'; photo: Media }>()
/** Copie : le contenu reste affiché pendant que la fenêtre se ferme. */
const shown = ref<typeof edited.value>()
const caption = ref('')
const error = ref('')
const isSaving = ref(false)
watch(edited, (next) => {
  if (!next) return
  shown.value = next
  caption.value = next.photo.caption ?? ''
  error.value = ''
})
async function save() {
  if (!edited.value || !props.record || isSaving.value) return
  isSaving.value = true
  error.value = ''
  const { kind, photo: { recordId } } = edited.value
  try {
    await editPhotos(props.record, kind === 'remove' ? { kind, recordId } : { kind, recordId, caption: caption.value })
    edited.value = undefined
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
const toast = useToast()
async function removePortrait() {
  if (!props.record) return
  try {
    await editPhotos(props.record, { kind: 'no-portrait' })
  } catch (cause) {
    toast.add(errorNotice(cause))
  }
}

const actionsOf = (photo: Media) => [
  [{ label: isPortrait(photo) ? 'Recadrer le portrait' : 'Choisir comme portrait', icon: 'i-lucide-circle-user-round', onSelect: () => frame(photo) }],
  ...(photo.caption === undefined ? [] : [[
    { label: photo.caption ? 'Modifier la légende' : 'Ajouter une légende', icon: 'i-lucide-pencil', onSelect: () => (edited.value = { kind: 'caption', photo }) },
    { label: 'Retirer la photo', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => (edited.value = { kind: 'remove', photo }) },
  ]]),
]
</script>

<template>
  <section aria-labelledby="photos-title">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h3 id="photos-title" class="text-lg font-semibold text-highlighted">Photos</h3>
      <div v-if="record" class="flex flex-wrap gap-2">
        <UButton v-if="hasPortrait" color="neutral" variant="ghost" icon="i-lucide-user-round-x" @click="removePortrait">Retirer le portrait</UButton>
        <UButton color="neutral" variant="ghost" icon="i-lucide-image-plus" @click="adder?.pick()">Ajouter des photos</UButton>
      </div>
    </div>
    <ul v-if="photos.length > 0" class="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
      <li v-for="photo in photos" :key="mediaKey(photo)" class="min-w-0">
        <div class="relative">
          <button
            v-if="!broken.has(mediaKey(photo))" type="button" :aria-label="`Agrandir : ${photo.title}`"
            class="block aspect-square w-full cursor-zoom-in overflow-hidden rounded-lg bg-elevated ring ring-default hover:ring-primary focus-visible:outline-2 focus-visible:outline-primary"
            @click="open(photo)"
          >
            <img :src="mediaUrl(tree.treeId, photo)" alt="" loading="lazy" decoding="async" class="size-full object-cover" @error="broken.add(mediaKey(photo))">
          </button>
          <a
            v-else :href="mediaUrl(tree.treeId, photo)" target="_blank" rel="noopener" :aria-label="`${photo.title} (image illisible)`"
            class="grid aspect-square w-full place-items-center rounded-lg bg-elevated p-3 text-center text-sm text-muted underline ring ring-default"
          >Image illisible</a>
          <UBadge v-if="isPortrait(photo)" class="absolute bottom-2 left-2" color="neutral" variant="solid">Portrait</UBadge>
          <UDropdownMenu v-if="record" :items="actionsOf(photo)" :content="{ align: 'end' }">
            <UButton class="absolute top-2 right-2 shadow-sm" color="neutral" variant="outline" icon="i-lucide-ellipsis-vertical" :aria-label="`Actions : ${photo.title}`" />
          </UDropdownMenu>
        </div>
        <p v-if="photo.caption !== ''" class="mt-2 text-sm break-words text-default">{{ photo.title }}</p>
      </li>
    </ul>
    <p v-else class="text-muted">Aucune photo pour l’instant.</p>

    <template v-if="record">
      <PhotoAdder ref="adder" :tree="tree" :person-id="personId" @added="onAdded" />
      <PortraitEditor v-model:target="framing" :tree-id="tree.treeId" />
      <UModal :open="edited !== undefined" :title="shown?.kind === 'remove' ? 'Retirer cette photo ?' : 'Légende de la photo'" @update:open="!$event && (edited = undefined)">
        <template #body>
          <form v-if="shown" id="caption-form" class="flex items-start gap-4" @submit.prevent="save">
            <img :src="mediaUrl(tree.treeId, shown.photo)" alt="" class="size-24 shrink-0 rounded-md bg-elevated object-cover">
            <p v-if="shown.kind === 'remove'" class="min-w-0 flex-1 text-default"><template v-if="isPortrait(shown.photo)">Le portrait part avec elle. </template>Tu pourras annuler depuis l’historique, jusqu’au prochain import d’un fichier.</p>
            <UFormField v-else label="Légende" class="min-w-0 flex-1"><UInput v-model="caption" size="lg" class="w-full" placeholder="Qui, où, quand ?" /></UFormField>
          </form>
          <UAlert v-if="error" class="mt-4" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" @click="edited = undefined">{{ shown?.kind === 'remove' ? 'Garder' : 'Annuler' }}</UButton>
            <UButton type="submit" form="caption-form" :color="shown?.kind === 'remove' ? 'error' : 'primary'" :loading="isSaving">{{ shown?.kind === 'remove' ? 'Retirer la photo' : 'Enregistrer' }}</UButton>
          </div>
        </template>
      </UModal>
    </template>
  </section>
</template>
