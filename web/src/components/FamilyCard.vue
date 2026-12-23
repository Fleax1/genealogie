<script setup lang="ts">
import { computed } from 'vue'
import type { CompactPerson } from '../../../core/compact.ts'
import { FAMILY_CARD, type FamilyNode } from '../../../core/family-view.ts'
import { shortLife } from '../../../core/lifespan.ts'
import { displayName, shortGiven } from '../../../core/names.ts'
import { fitText } from '../fit-text.ts'
import { gapText } from '../missing.ts'
import DraftBadge from './DraftBadge.vue'
import GapBadge from './GapBadge.vue'
import PersonDisc from './PersonDisc.vue'

const props = defineProps<{ node: FamilyNode; person: CompactPerson | undefined; color: string | undefined; isSelected: boolean; gaps?: string[]; isSpotlit?: boolean; /** Ce que ferait une carte inconnue si on la touchait. Absent : elle ne se touche pas. */ addLabel?: string | undefined; /** Propositions de Claude en attente sur cette personne. */ waiting?: number }>()
defineEmits<{ choose: []; more: []; add: [] }>()

const { width, height } = FAMILY_CARD
const middle = width / 2
const room = width - 20
const MAX_NUMBER = 17
const texts = computed(() => {
  const { given = '', surname = '', life = '', isHidden } = props.person ?? {}
  // « Personne vivante », sur deux lignes.
  if (isHidden) return { given: given.split(' ')[0], surname: '', life: given.split(' ')[1] }
  return {
    given: fitText([given, shortGiven(given), given.split(' ')[0] ?? ''], room, '500 13px'),
    surname: fitText([surname.toLocaleUpperCase('fr')], room, '700 12px'),
    life: fitText([life, shortLife(life)], room, '400 12px'),
  }
})
/** Numéro d'Aboville, au bas de la carte. Trop long, il garde sa fin : elle distingue les frères et sœurs. */
const tag = computed(() => {
  const { number } = props.node
  if (!number) return undefined
  const text = number.length > MAX_NUMBER ? `…${number.slice(1 - MAX_NUMBER)}` : number
  return { text, width: Math.max(26, text.length * 6.4 + 14) }
})
const unknown = computed(() => props.node.relation.split(' '))
const label = computed(() => (props.person ? [displayName(props.person), props.person.life, props.node.relation, props.node.isDraft && 'proposition de Claude', props.node.number && `n° ${props.node.number}`].filter(Boolean).join(', ') : ''))
</script>

<template>
  <g
    v-if="person"
    class="tree-card"
    :class="{ 'is-center': node.isCenter, 'is-selected': isSelected, 'has-gaps': isSpotlit && gaps?.length, 'has-no-gap': isSpotlit && !gaps?.length, 'is-outside': node.isOutside, 'is-draft': node.isDraft }"
    role="button"
    tabindex="0"
    :aria-label="label"
    :aria-description="gapText(gaps) || undefined"
    :aria-pressed="isSelected"
    :data-person="person.id"
    @click="$emit('choose')"
    @keydown.enter.prevent="$emit('choose')"
    @keydown.space.prevent="$emit('choose')"
  >
    <title>{{ displayName(person) }}</title>
    <rect class="halo" x="-6" y="-6" :width="width + 12" :height="height + 12" rx="22" />
    <rect class="shadow" x="1" y="5" :width="width - 2" :height="height" rx="16" />
    <rect class="shadow" y="2" :width="width" :height="height" rx="16" />
    <rect class="surface" :width="width" :height="height" rx="16" :stroke-dasharray="node.firstNumber ? '5 5' : undefined" />
    <rect v-if="color" class="band" :width="width" :height="height" rx="16" clip-path="url(#family-band)" :fill="color" />
    <PersonDisc :person="person" :sex="node.sex" :cx="middle" :cy="42" :r="29" />
    <g v-if="node.isRepeated" class="twin" :transform="`translate(${middle + 24} 64)`">
      <title>Présent à plusieurs places</title>
      <circle r="9" /><text text-anchor="middle" dominant-baseline="central" font-size="10">×2</text>
    </g>
    <text class="given" :x="middle" y="91" text-anchor="middle">{{ texts.given }}</text>
    <text class="surname" :x="middle" y="107" text-anchor="middle">{{ texts.surname }}</text>
    <text class="life" :x="middle" :y="person.isHidden ? 107 : 125" text-anchor="middle">{{ texts.life }}</text>
    <g v-if="tag" class="number" :data-number="node.number" :transform="`translate(${middle} ${height})`">
      <rect :x="-tag.width / 2" y="-9" :width="tag.width" height="18" rx="9" /><text text-anchor="middle" dominant-baseline="central">{{ tag.text }}</text>
    </g>
    <DraftBadge v-if="waiting && !node.isDraft" :count="waiting" :x="6" :y="6" />
    <GapBadge v-if="gaps?.length" :gaps="gaps" :x="width - 6" :y="6" />
  </g>
  <g
    v-else class="tree-card is-unknown" :role="addLabel && 'button'" :tabindex="addLabel ? 0 : undefined" :aria-label="addLabel"
    @click="addLabel && $emit('add')" @keydown.enter.prevent="addLabel && $emit('add')" @keydown.space.prevent="addLabel && $emit('add')"
  >
    <title v-if="addLabel">{{ addLabel }}</title>
    <rect v-if="addLabel" class="halo" x="-6" y="-6" :width="width + 12" :height="height + 12" rx="22" />
    <rect class="surface" x="0.75" y="0.75" :width="width - 1.5" :height="height - 1.5" rx="16" />
    <PersonDisc v-if="!addLabel" :cx="middle" :cy="42" :r="29" />
    <g v-else class="add" :transform="`translate(${middle} 42)`"><circle r="29" /><path d="M-9 0H9M0 -9V9" /></g>
    <text class="life" :x="middle" y="95" text-anchor="middle">{{ unknown[0] }}</text>
    <text class="life" :x="middle" y="111" text-anchor="middle">{{ unknown[1] }}</text>
  </g>
  <g v-if="node.hasMore" class="tree-more" role="button" tabindex="0" aria-label="Afficher la génération suivante" :transform="`translate(${middle} ${height + 27})`" @click="$emit('more')" @keydown.enter.prevent="$emit('more')" @keydown.space.prevent="$emit('more')">
    <title>Afficher la génération suivante</title>
    <circle r="12" /><path d="M-4 -2L0 2L4 -2" />
  </g>
</template>
