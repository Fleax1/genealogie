<script setup lang="ts">
import { sectorPath, type WheelSector } from '../../../../core/views/wheel-view.ts'
import { useBranchColors } from '../../ui/branch-colors.ts'

/** La roue en petit, pour la mini-carte. */
defineProps<{ sectors: readonly WheelSector[] }>()
const { colorOf } = useBranchColors()
const fillOf = ({ sosa, branch }: WheelSector) => (sosa === 1n ? 'var(--ui-primary)' : (colorOf(branch) ?? 'var(--ui-border-accented)'))
</script>

<template>
  <template v-for="sector in sectors" :key="String(sector.sosa)">
    <path v-if="sector.id !== undefined" :d="sectorPath(sector)" :style="{ fill: fillOf(sector) }" />
  </template>
</template>
