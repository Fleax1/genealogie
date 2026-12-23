<script setup lang="ts">
import { computed } from 'vue'
import type { TreeIndex } from '../../../../core/tree/compact.ts'
import type { Box } from '../../../../core/views/tree-drawing.ts'
import { sectorPath, type WheelSector } from '../../../../core/views/wheel-view.ts'
import WheelCard from './WheelCard.vue'

/** Secteurs de la roue d'ascendance. Celui de la personne choisie est entouré à chacune de ses places. */
const props = defineProps<{
  tree: TreeIndex
  sectors: readonly WheelSector[]
  isNear: (box: Box) => boolean
  scale: number
  chosenId: number | undefined
  gapLabels: (id: number) => string[]
  isSpotlit: boolean
}>()
defineEmits<{ choose: [sector: WheelSector] }>()

/** Taille à l'écran, en pixels, sous laquelle un texte ne ferait que ralentir. */
const LEGIBLE = 3.5
const chosen = computed(() => (props.chosenId === undefined ? [] : props.sectors.filter(({ id }) => id === props.chosenId)))
</script>

<template>
  <template v-for="sector in sectors" :key="String(sector.sosa)">
    <WheelCard
      v-if="isNear(sector.box)" :sector="sector" :person="sector.id === undefined ? undefined : tree.personOf.get(sector.id)" :legible-size="LEGIBLE / scale"
      :is-selected="sector.id !== undefined && sector.id === chosenId" :gaps="sector.id === undefined ? [] : gapLabels(sector.id)" :is-spotlit="isSpotlit" @choose="$emit('choose', sector)"
    />
  </template>
  <!-- Par-dessus les voisins, qui cacheraient la moitié du trait. -->
  <template v-for="sector in sectors" :key="`propose.${sector.sosa}`"><path v-if="sector.isDraft && isNear(sector.box)" class="wheel-draft" :d="sectorPath(sector)" /></template>
  <path v-for="sector in chosen" :key="`choisi.${sector.sosa}`" class="wheel-halo" :d="sectorPath(sector)" />
</template>
