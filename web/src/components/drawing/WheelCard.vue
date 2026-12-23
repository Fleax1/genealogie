<script setup lang="ts">
import { computed } from 'vue'
import type { CompactPerson } from '../../../../core/tree/compact.ts'
import { shortLife } from '../../../../core/dates/lifespan.ts'
import { displayName, shortGiven } from '../../../../core/text/names.ts'
import { sectorPath, sectorTexts, type WheelSector } from '../../../../core/views/wheel-view.ts'
import { useBranchColors } from '../../ui/branch-colors.ts'
import { fitText } from '../../ui/fit-text.ts'
import { gapText } from '../../data/missing.ts'
import { formatNumber } from '../../data/trees.ts'
import GapBadge from '../research/GapBadge.vue'

const props = defineProps<{ sector: WheelSector; person: CompactPerson | undefined; legibleSize: number; isSelected: boolean; gaps: string[]; isSpotlit: boolean }>()
defineEmits<{ choose: [] }>()

const { colorOf } = useBranchColors()
const isCenter = computed(() => props.sector.sosa === 1n)
/** De plus en plus clair en s'éloignant du centre. */
const fill = computed(() => {
  const color = props.person && !isCenter.value ? colorOf(props.sector.branch) : undefined
  return color && `color-mix(in oklab, ${color} ${46 - 3 * props.sector.generation}%, var(--tree-card))`
})

type Line = { kind: 'given' | 'surname' | 'life'; choices: string[] }
const lines = computed((): Line[] => {
  const { person, sector } = props
  if (!person) {
    const [first = '', second = ''] = sector.relation!.split(' ')
    return [{ kind: 'life', choices: [sector.relation!, second === 'inconnu' || second === 'inconnue' ? `${first} ?` : '?'] }]
  }
  const { given, surname, life = '' } = person
  const first = given.split(' ')[0] ?? ''
  const upper = surname.toLocaleUpperCase('fr')
  const years: Line = { kind: 'life', choices: [life, shortLife(life)] }
  const whole: Line = { kind: 'given', choices: [displayName(person), ...(given ? [`${shortGiven(given)} ${surname}`, `${first} ${surname}`] : [])] }
  const count = isCenter.value ? 3 : sectorTexts(sector).length
  if (count === 1) return [whole]
  if (count === 2) return [whole, years]
  return [{ kind: 'given', choices: [given, shortGiven(given), first] }, { kind: 'surname', choices: [upper] }, years]
})
const WEIGHTS = { given: 500, surname: 700, life: 400 }
const texts = computed(() => {
  const { sector } = props
  const places = isCenter.value ? [-18, 2, 22].map((y) => ({ room: 128, size: 14, transform: `translate(0 ${y})`, arc: undefined })) : sectorTexts(sector)
  // Une seule ligne se met au milieu.
  const shown = lines.value.length === 1 && places.length === 3 ? [places[1]!] : places
  return shown.flatMap((place, index) => {
    const line = lines.value[index]
    if (!line || place.size < props.legibleSize) return []
    const size = line.kind === 'given' ? place.size : place.size - 1
    const text = fitText(line.choices, place.room, `${WEIGHTS[line.kind]} ${size}px`)
    return text === '…' || !text ? [] : [{ ...place, kind: line.kind, size, text, id: `roue-${sector.sosa}-${index}` }]
  })
})
/** Dans l'angle extérieur, à l'écart du texte. Au-delà de la septième génération, il n'y a plus la place. */
const badge = computed(() => {
  const { generation, start, outer } = props.sector
  if (generation > 7 || props.legibleSize > 11) return undefined
  if (isCenter.value) return { x: 0, y: -52 }
  const radius = outer - 15
  const angle = (start * Math.PI) / 180 + 15 / radius
  return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) }
})
const label = computed(() => [displayName(props.person), props.person?.life, props.sector.isDraft && 'proposition', `Sosa ${formatNumber(props.sector.sosa)}`].filter(Boolean).join(', '))
</script>

<template>
  <g
    v-if="person"
    class="tree-card wheel-card"
    :class="{ 'is-center': isCenter, 'has-gaps': isSpotlit && gaps.length, 'has-no-gap': isSpotlit && !gaps.length, 'is-outside': sector.isOutside, 'is-draft': sector.isDraft }"
    role="button"
    tabindex="0"
    :aria-label="label"
    :aria-description="gapText(gaps) || undefined"
    :aria-pressed="isSelected"
    :data-sosa="sector.sosa"
    @click="$emit('choose')"
    @keydown.enter.prevent="$emit('choose')"
    @keydown.space.prevent="$emit('choose')"
  >
    <title>{{ label }}</title>
    <path class="surface" :d="sectorPath(sector)" :style="fill && { fill }" />
    <template v-for="text in texts" :key="text.id">
      <path v-if="text.arc" :id="text.id" :d="text.arc" fill="none" />
      <text :class="text.kind" :style="{ fontSize: `${text.size}px` }" :transform="text.transform" text-anchor="middle" dominant-baseline="central">
        <textPath v-if="text.arc" :href="`#${text.id}`" startOffset="50%">{{ text.text }}</textPath>
        <template v-else>{{ text.text }}</template>
      </text>
    </template>
    <GapBadge v-if="isSpotlit && gaps.length && badge" :gaps="gaps" :x="badge.x" :y="badge.y" />
  </g>
  <g v-else class="tree-card wheel-card is-unknown" :data-unknown="sector.sosa">
    <title>{{ sector.relation }}</title>
    <path class="surface" :d="sectorPath(sector)" />
    <template v-for="text in texts" :key="text.id">
      <path v-if="text.arc" :id="text.id" :d="text.arc" fill="none" />
      <text class="life" :style="{ fontSize: `${text.size}px` }" :transform="text.transform" text-anchor="middle" dominant-baseline="central">
        <textPath v-if="text.arc" :href="`#${text.id}`" startOffset="50%">{{ text.text }}</textPath>
        <template v-else>{{ text.text }}</template>
      </text>
    </template>
  </g>
</template>
