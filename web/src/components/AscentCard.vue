<script setup lang="ts">
import { computed } from 'vue'
import { ASCENT_CARD, type AscentNode } from '../../../core/ascent-view.ts'
import type { CompactPerson } from '../../../core/compact.ts'
import { shortLife } from '../../../core/lifespan.ts'
import { displayName, shortGiven } from '../../../core/names.ts'
import { fitText } from '../fit-text.ts'
import { formatNumber } from '../trees.ts'
import { gapText } from '../missing.ts'
import DraftBadge from './DraftBadge.vue'
import GapBadge from './GapBadge.vue'
import PersonDisc from './PersonDisc.vue'

const props = defineProps<{ node: AscentNode; person: CompactPerson; color: string | undefined; isSelected: boolean; gaps?: string[]; isSpotlit?: boolean; waiting?: number }>()
defineEmits<{ choose: []; more: [] }>()

const { width, height } = ASCENT_CARD
const LEFT = 60
const sosa = computed(() => `Sosa ${formatNumber(props.node.sosa)}`)
const texts = computed(() => {
  const { given, surname, life = '' } = props.person
  const first = given.split(' ')[0] ?? ''
  const room = width - LEFT - 10
  const names = [displayName(props.person), ...(given ? [`${shortGiven(given)} ${surname}`, `${first} ${surname}`] : [])]
  return {
    name: fitText(names, room, '600 13px'),
    life: fitText([life, shortLife(life)], room, '400 12px'),
    // Le numéro seul quand il est trop long pour la carte.
    sosa: fitText([props.node.firstSosa ? `${sosa.value} · déjà Sosa ${formatNumber(props.node.firstSosa)}` : sosa.value, sosa.value], room, '600 11px'),
  }
})
const label = computed(() => [displayName(props.person), props.person.life, props.node.isDraft && 'proposition de Claude', sosa.value].filter(Boolean).join(', '))
</script>

<template>
  <g
    class="tree-card"
    :class="{ 'is-center': node.sosa === 1n, 'is-selected': isSelected, 'has-gaps': isSpotlit && gaps?.length, 'has-no-gap': isSpotlit && !gaps?.length, 'is-outside': node.isOutside, 'is-draft': node.isDraft }"
    role="button"
    tabindex="0"
    :aria-label="label"
    :aria-description="gapText(gaps) || undefined"
    :aria-pressed="isSelected"
    :data-sosa="node.sosa"
    @click="$emit('choose')"
    @keydown.enter.prevent="$emit('choose')"
    @keydown.space.prevent="$emit('choose')"
  >
    <title>{{ displayName(person) }}</title>
    <rect class="halo" x="-4" y="-4" :width="width + 8" :height="height + 8" rx="18" />
    <rect class="shadow" y="2" :width="width" :height="height" rx="14" />
    <rect class="surface" :width="width" :height="height" rx="14" :stroke-dasharray="node.firstSosa ? '5 5' : undefined" />
    <rect v-if="color" class="band" :width="width" :height="height" rx="14" clip-path="url(#family-band)" :fill="color" />
    <PersonDisc :person="person" :sex="node.sex" :cx="34" :cy="height / 2" :r="19" />
    <text class="sosa" :x="LEFT" y="17">{{ texts.sosa }}</text>
    <text class="given" :x="LEFT" y="33" font-weight="600">{{ texts.name }}</text>
    <text class="life" :x="LEFT" y="49">{{ texts.life }}</text>
    <DraftBadge v-if="waiting && !node.isDraft" :count="waiting" :x="4" :y="4" />
    <GapBadge v-if="gaps?.length" :gaps="gaps" :x="width - 4" :y="4" />
  </g>
  <g v-if="node.hasMore" class="tree-more" role="button" tabindex="0" aria-label="Afficher la génération suivante" :transform="`translate(${width + 18} ${height / 2})`" @click="$emit('more')" @keydown.enter.prevent="$emit('more')" @keydown.space.prevent="$emit('more')">
    <title>Afficher la génération suivante</title>
    <circle r="12" /><path d="M-2 -4L2 0L-2 4" />
  </g>
</template>
