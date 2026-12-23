<script lang="ts">
import type { AtlasView } from '../../ui/atlas.ts'

/** Dernière vue de chaque arbre : revenir d'une fiche retrouve la carte où elle était. */
const views = new Map<string, AtlasView>()
</script>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, watchEffect } from 'vue'
import type { Position } from '../../../../core/places/gazetteer.ts'
import { createAtlas, type Atlas, type AtlasDot, type AtlasLabel, type AtlasLine, type AtlasSpot } from '../../ui/atlas.ts'
import { readMapFile } from '../../data/places.ts'

/** Fond de carte et points. Tout ce qui est dessiné ici existe aussi en liste à côté, pour le clavier et les lecteurs d'écran. */
const props = defineProps<{
  /** Contenu montré : un changement recadre la carte. */
  name: string
  spots: readonly AtlasSpot[]
  lines: readonly AtlasLine[]
  dots: readonly AtlasDot[]
  movingLines: readonly AtlasLine[]
  movingDots: readonly AtlasDot[]
  labels: readonly AtlasLabel[]
  draft: Position | undefined
  /** Pays dessinés avec leurs régions. */
  detailed: readonly string[]
  /** Endroits à cadrer. */
  extent: readonly Position[]
  /** Tout, lieux vagues compris, pour le bouton « Tout voir ». */
  whole: readonly Position[]
  /** Un panneau occupe la droite, ou le bas sur téléphone. */
  hasPanel: boolean
}>()
const emit = defineEmits<{ choose: [key: string | undefined, at: Position] }>()

const box = useTemplateRef('box')
const atlas = shallowRef<Atlas>()
const isBroken = ref(false)
const isReady = ref(false)

/** Place prise par les réglages et le panneau autour de la carte. */
function padding() {
  const { clientWidth = 0, clientHeight = 0 } = box.value ?? {}
  if (clientWidth >= 640) return { top: 100, right: props.hasPanel ? 420 : 80, bottom: props.hasPanel ? 70 : 130, left: 80 }
  return { top: props.hasPanel ? 80 : 150, right: 45, bottom: props.hasPanel ? 0.55 * clientHeight + 40 : 220, left: 45 }
}
const fit = (isAnimated = true, points = props.extent) => atlas.value?.fit(points, padding(), isAnimated)
defineExpose({ fit, flyTo: (at: Position, zoom?: number) => atlas.value?.flyTo(at, zoom, true) })

/** Contours déjà lus. Leur absence ne prive pas des points. */
const outlines = new Map<string, GeoJSON.FeatureCollection>()
let world: GeoJSON.FeatureCollection | undefined
async function drawOutlines() {
  const read = (name: string) => readMapFile<GeoJSON.FeatureCollection>(`contours/${name}`).catch(() => undefined)
  const missing = props.detailed.filter((code) => !outlines.has(code))
  world ??= await read('monde')
  const show = () => world && atlas.value?.setOutlines(world, new Map([...outlines].filter(([code]) => props.detailed.includes(code))))
  show()
  await Promise.all(missing.map(async (code) => {
    const found = await read(code)
    if (found) outlines.set(code, found)
  }))
  show()
}

onMounted(() => {
  const known = views.get(props.name)
  try {
    atlas.value = createAtlas(box.value!, { choose: (key, at) => emit('choose', key, at) }, known)
  } catch {
    isBroken.value = true
    return
  }
  if (!known) fit(false)
  void atlas.value.ready.then(() => (isReady.value = true))
  void drawOutlines()
  watch(() => props.detailed.join(), () => void drawOutlines())
  watchEffect(() => atlas.value?.setSpots(props.spots))
  watchEffect(() => atlas.value?.setLines(props.lines))
  watchEffect(() => atlas.value?.setDots(props.dots))
  watchEffect(() => atlas.value?.setLines(props.movingLines, true))
  watchEffect(() => atlas.value?.setDots(props.movingDots, true))
  watchEffect(() => atlas.value?.setNames(props.labels))
  watchEffect(() => atlas.value?.setDraft(props.draft))
  watch(() => props.name, () => fit())
})
onBeforeUnmount(() => {
  if (atlas.value) views.set(props.name, atlas.value.view())
  atlas.value?.remove()
})
</script>

<template>
  <div class="atlas absolute inset-0 bg-(--map-sea)" :data-ready="isReady">
    <div ref="box" class="absolute! inset-0" />
    <div v-if="isBroken" class="absolute inset-0 grid place-items-center p-6">
      <p class="tree-float max-w-sm p-5 text-center text-default" role="alert">Ce navigateur ne peut pas dessiner la carte : l’accélération graphique (WebGL) est coupée. La liste des lieux reste disponible.</p>
    </div>
    <div v-else class="tree-float absolute bottom-5 left-3 flex items-center gap-0.5 p-1 sm:bottom-4 sm:left-4">
      <UButton color="neutral" variant="ghost" icon="i-lucide-minus" size="lg" aria-label="Dézoomer" @click="atlas?.zoomBy(-1)" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-plus" size="lg" aria-label="Zoomer" @click="atlas?.zoomBy(1)" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-maximize" size="lg" aria-label="Tout voir" title="Tout voir" @click="fit(true, whole)" />
    </div>
  </div>
</template>
