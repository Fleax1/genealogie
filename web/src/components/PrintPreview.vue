<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { Paper } from '../../../core/print.ts'
import { ApiError, type PrintedFile } from '../api.ts'
import { formatSize, messageOf, plural } from '../trees.ts'
import PdfPreview from './PdfPreview.vue'

/** Prépare un document sur le serveur, le montre et le donne à télécharger. */
const props = defineProps<{
  /** Décrit le document voulu. Un changement le refait. undefined : rien à préparer. */
  wanted: string | undefined
  print: (signal: AbortSignal) => Promise<PrintedFile>
  /** Ce qu'il reste à choisir. */
  todo: string
  paper: Paper
}>()

const printed = shallowRef<PrintedFile>()
const url = ref('')
const pages = ref(0)
const error = ref('')
const isWorking = ref(false)
const isRealSize = ref(false)
let controller: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined
function abandon() {
  clearTimeout(timer)
  controller?.abort()
}
function forget() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = ''
}
async function prepare() {
  abandon()
  if (props.wanted === undefined) return
  const mine = (controller = new AbortController())
  isWorking.value = true
  error.value = ''
  try {
    const next = await props.print(mine.signal)
    if (mine.signal.aborted) return
    forget()
    printed.value = next
    url.value = URL.createObjectURL(new Blob([next.content], { type: 'application/pdf' }))
  } catch (cause) {
    if (mine.signal.aborted) return
    forget()
    printed.value = undefined
    error.value = cause instanceof ApiError ? messageOf(cause) : 'L’aperçu n’a pas pu s’afficher.'
  } finally {
    if (mine === controller) isWorking.value = false
  }
}
// Plusieurs cases cochées à la suite ne demandent qu'un document.
watch(() => props.wanted, (next, before) => {
  abandon()
  if (next === undefined) {
    forget()
    printed.value = undefined
    isWorking.value = false
    return
  }
  isWorking.value = true
  timer = setTimeout(() => void prepare(), before === undefined ? 0 : 500)
}, { immediate: true })
onUnmounted(() => {
  abandon()
  forget()
})

const facts = computed(() => {
  if (!printed.value || pages.value === 0) return ''
  const { body, small } = printed.value.points
  const size = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
  return `${plural(pages.value, 'page')} ${props.paper.toUpperCase()}, ${formatSize(printed.value.content.byteLength)}. Texte de ${size(body)} points sur le papier, jamais moins de ${size(small)}.`
})
</script>

<template>
  <section aria-labelledby="preview-title" :aria-busy="isWorking" class="min-w-0 space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="preview-title" class="text-lg font-semibold text-highlighted">Aperçu</h2>
      <div v-if="url" class="flex flex-wrap gap-2">
        <UButton color="neutral" variant="ghost" :icon="isRealSize ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'" @click="isRealSize = !isRealSize">{{ isRealSize ? 'Voir la page entière' : 'Taille réelle' }}</UButton>
        <UButton color="neutral" variant="subtle" icon="i-lucide-external-link" :href="url" target="_blank" external :disabled="isWorking">Ouvrir</UButton>
        <UButton icon="i-lucide-download" :href="url" external :download="printed?.fileName" :disabled="isWorking">Télécharger le PDF</UButton>
      </div>
    </div>
    <p v-if="todo" class="text-muted">{{ todo }}</p>
    <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: prepare }]" />
    <p v-if="isWorking" class="flex items-center gap-2 text-muted" role="status"><UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" /> Préparation du document…</p>
    <p v-else-if="facts" class="text-muted" data-testid="facts">{{ facts }}</p>
    <UAlert v-if="printed && printed.leftOut > 0 && !isWorking" color="warning" variant="subtle" icon="i-lucide-image-off" :description="`${plural(printed.leftOut, 'image n’a', 'images n’ont')} pas pu entrer dans le document : trop lourde, abîmée ou dans un format qui ne s’imprime pas.`" />
    <PdfPreview v-if="printed" class="transition-opacity" :class="isWorking && 'opacity-50'" :content="printed.content" :is-real-size="isRealSize" @pages="pages = $event" @failed="error = 'L’aperçu n’a pas pu s’afficher. Tu peux quand même télécharger le PDF.'" />
  </section>
</template>
