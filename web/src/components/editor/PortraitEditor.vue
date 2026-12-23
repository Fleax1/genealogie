<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { clampCrop, firstCrop, MAX_ZOOM, zoomCrop, type Crop } from '../../../../core/edit/photos.ts'
import { mediaUrl } from '../../api.ts'
import { useEditing, type PortraitTarget } from '../../data/editing.ts'
import { cutPortrait, UnreadableImage } from '../../ui/photo-image.ts'
import { messageOf } from '../../data/trees.ts'

/** Cadrage du portrait dans un rond : glisser pour déplacer, curseur, molette ou pincement pour agrandir. */
const props = defineProps<{ treeId: number }>()
const target = defineModel<PortraitTarget | undefined>('target', { required: true })
const { choosePortrait } = useEditing(() => props.treeId)

/** Copie de la cible : l'image reste affichée pendant que la fenêtre se ferme. */
const shown = ref<PortraitTarget>()
const image = shallowRef<HTMLImageElement>()
const crop = ref<Crop>()
const error = ref('')
const isSaving = ref(false)
watch(target, (next) => {
  if (!next) return
  shown.value = next
  image.value = crop.value = undefined
  error.value = ''
})

function start(event: Event) {
  const element = event.target as HTMLImageElement
  const { naturalWidth: width, naturalHeight: height } = element
  image.value = element
  crop.value = shown.value?.crop ? clampCrop(shown.value.crop, width, height) : firstCrop(width, height)
}
const zoom = computed({
  get: () => (image.value && crop.value ? Math.min(image.value.naturalWidth, image.value.naturalHeight) / crop.value.size : 1),
  set: (value) => {
    if (!image.value || !crop.value) return
    crop.value = zoomCrop(crop.value, Math.min(MAX_ZOOM, Math.max(1, value)), image.value.naturalWidth, image.value.naturalHeight)
  },
})
/** Déplace la zone, en part de sa taille. */
function move(x: number, y: number) {
  if (!image.value || !crop.value) return
  const { left, top, size } = crop.value
  crop.value = clampCrop({ left: left + x * size, top: top + y * size, size }, image.value.naturalWidth, image.value.naturalHeight)
}
const style = computed(() => {
  if (!image.value || !crop.value) return { visibility: 'hidden' as const }
  const { left, top, size } = crop.value
  const percent = (value: number) => `${(value / size) * 100}%`
  return { left: percent(-left), top: percent(-top), width: percent(image.value.naturalWidth), height: percent(image.value.naturalHeight) }
})

const pointers = new Map<number, { x: number; y: number }>()
const spread = () => {
  const [one, other] = [...pointers.values()]
  return one && other ? Math.hypot(one.x - other.x, one.y - other.y) : 0
}
function press(event: PointerEvent) {
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
}
function drag(event: PointerEvent) {
  const before = pointers.get(event.pointerId)
  if (!before) return
  const [frame, wide] = [(event.currentTarget as HTMLElement).clientWidth, spread()]
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  // Deux doigts partagent le déplacement.
  move((before.x - event.clientX) / frame / pointers.size, (before.y - event.clientY) / frame / pointers.size)
  if (wide > 0) zoom.value *= spread() / wide
}
const release = (event: PointerEvent) => pointers.delete(event.pointerId)
const STEP = 0.05
const KEYS: Record<string, () => void> = {
  ArrowLeft: () => move(-STEP, 0), ArrowRight: () => move(STEP, 0), ArrowUp: () => move(0, -STEP), ArrowDown: () => move(0, STEP),
  '+': () => (zoom.value *= 1.1), '-': () => (zoom.value /= 1.1),
}
function type(event: KeyboardEvent) {
  const act = KEYS[event.key]
  if (!act) return
  event.preventDefault()
  act()
}

async function save() {
  if (!shown.value || !image.value || !crop.value || isSaving.value) return
  isSaving.value = true
  error.value = ''
  try {
    const portrait = await cutPortrait(image.value, crop.value)
    await choosePortrait(shown.value.record, portrait, shown.value.image.recordId, crop.value)
    target.value = undefined
  } catch (cause) {
    error.value = cause instanceof UnreadableImage ? cause.message : messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <UModal :open="target !== undefined" title="Cadrer le portrait" :dismissible="!isSaving" @update:open="!$event && (target = undefined)">
    <template #description>Place le visage dans le rond : fais glisser la photo, puis agrandis-la.</template>
    <template #body>
      <div v-if="shown" class="space-y-5">
        <div
          class="relative mx-auto aspect-square w-full max-w-72 cursor-grab touch-none overflow-hidden rounded-lg bg-elevated select-none focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
          role="group" tabindex="0" aria-label="Cadre du portrait. Les flèches déplacent la photo, plus et moins l’agrandissent."
          @pointerdown="press" @pointermove="drag" @pointerup="release" @pointercancel="release" @keydown="type" @wheel.prevent="zoom *= $event.deltaY < 0 ? 1.08 : 1 / 1.08"
        >
          <img :key="shown.image.recordId" :src="mediaUrl(treeId, shown.image)" alt="" draggable="false" class="pointer-events-none absolute max-w-none" :style="style" @load="start" @error="error = 'Cette image ne s’ouvre pas dans ce navigateur.'">
          <div class="portrait-mask pointer-events-none absolute inset-0 rounded-full" />
        </div>
        <div class="mx-auto flex max-w-72 items-center gap-3">
          <UIcon name="i-lucide-zoom-out" class="size-5 shrink-0 text-muted" />
          <USlider v-model="zoom" :min="1" :max="MAX_ZOOM" :step="0.05" aria-label="Agrandissement" />
          <UIcon name="i-lucide-zoom-in" class="size-5 shrink-0 text-muted" />
        </div>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :disabled="isSaving" @click="target = undefined">Annuler</UButton>
        <UButton :loading="isSaving" :disabled="!crop" @click="save">Enregistrer le portrait</UButton>
      </div>
    </template>
  </UModal>
</template>
