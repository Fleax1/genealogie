<script setup lang="ts">
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'

/** Aperçu du PDF lui-même, page par page : ce qui est à l'écran est ce qui sera imprimé. */
const props = defineProps<{ content: ArrayBuffer; /** Aussi grand que sur le papier, sur un écran ordinaire. */ isRealSize: boolean; /** Agrandissement fait autour de l'aperçu : les pages se dessinent plus finement. */ sharpness?: number }>()
const emit = defineEmits<{ pages: [count: number]; failed: [] }>()

GlobalWorkerOptions.workerSrc = workerUrl

/** Points par pixel de l'écran, à la taille réelle. */
const REAL_SCALE = 96 / 72
/** Un téléphone très fin n'a pas besoin de plus, et sa mémoire est comptée. */
const MAX_PIXELS = 12e6

const pages = ref<{ width: number; height: number }[]>([])
const frame = useTemplateRef('frame')
const current = shallowRef<PDFDocumentProxy>()
const tasks = new Map<number, RenderTask>()
let observer: IntersectionObserver | undefined
let turn = 0

function stop() {
  observer?.disconnect()
  for (const task of tasks.values()) task.cancel()
  tasks.clear()
}
async function draw(canvas: HTMLCanvasElement, number: number, mine: number) {
  const page = await current.value?.getPage(number)
  if (!page || mine !== turn) return
  const base = page.getViewport({ scale: 1 })
  const wanted = (canvas.clientWidth / base.width) * devicePixelRatio * (props.sharpness ?? 1)
  const viewport = page.getViewport({ scale: Math.min(wanted, Math.sqrt(MAX_PIXELS / (base.width * base.height))) })
  const [width, height] = [Math.round(viewport.width), Math.round(viewport.height)]
  // Une page déjà lisible le reste pendant qu'elle se redessine à part.
  const target = canvas.dataset.drawn ? document.createElement('canvas') : canvas
  target.width = width
  target.height = height
  tasks.get(number)?.cancel()
  const task = page.render({ canvas: target, viewport })
  tasks.set(number, task)
  // Une page remplacée avant d'être finie n'est pas une panne.
  const isDone = await task.promise.then(() => true, () => false)
  if (!isDone || mine !== turn) return
  if (target !== canvas) {
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(target, 0, 0)
  }
  canvas.dataset.drawn = 'true'
}
/** Seules les pages proches de l'écran sont dessinées : un document peut en avoir deux cents. */
async function show() {
  stop()
  const mine = ++turn
  await nextTick()
  if (mine !== turn) return
  observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const canvas = target as HTMLCanvasElement
      const number = Number(canvas.dataset.page)
      if (isIntersecting) void draw(canvas, number, mine)
      else {
        tasks.get(number)?.cancel()
        canvas.width = canvas.height = 0
        delete canvas.dataset.drawn
      }
    }
  }, { rootMargin: '800px' })
  for (const canvas of frame.value?.querySelectorAll('canvas') ?? []) observer.observe(canvas)
}

let opening = 0
watch(() => props.content, async (content) => {
  const mine = ++opening
  try {
    // Le lecteur prend possession des octets : le téléchargement garde les siens.
    const next = await getDocument({ data: content.slice(0), useWasm: false, wasmUrl: new URL('/assets/pdf/', location.href).href }).promise
    if (mine !== opening) return void next.loadingTask.destroy()
    const first = (await next.getPage(1)).getViewport({ scale: 1 })
    if (mine !== opening) return void next.loadingTask.destroy()
    void current.value?.loadingTask.destroy()
    current.value = next
    // Toutes les pages d'un document ont le même format.
    pages.value = Array.from({ length: next.numPages }, () => ({ width: first.width, height: first.height }))
    emit('pages', next.numPages)
    await show()
  } catch {
    if (mine === opening) emit('failed')
  }
}, { immediate: true })
watch(() => [props.isRealSize, props.sharpness], show)
onUnmounted(() => {
  opening++
  turn++
  stop()
  void current.value?.loadingTask.destroy()
})
</script>

<template>
  <div ref="frame" class="space-y-6 overflow-x-auto p-1">
    <figure v-for="(page, index) in pages" :key="index" class="space-y-2" :class="isRealSize && 'w-max min-w-full'">
      <!-- Une page qui se dessine est noire tant qu'elle n'est pas finie : elle ne se montre qu'ensuite. -->
      <div class="mx-auto bg-white shadow-md ring ring-default" :style="{ width: isRealSize ? `${page.width * REAL_SCALE}px` : '100%', aspectRatio: `${page.width} / ${page.height}` }">
        <canvas :data-page="index + 1" role="img" :aria-label="`Page ${index + 1}`" class="block size-full not-data-drawn:opacity-0" />
      </div>
      <figcaption v-if="pages.length > 1" class="text-center text-sm text-muted tabular-nums">{{ index + 1 }} sur {{ pages.length }}</figcaption>
    </figure>
  </div>
</template>
