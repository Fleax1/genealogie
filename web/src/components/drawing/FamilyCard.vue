<script setup lang="ts">
import { computed } from 'vue'
import type { CompactPerson } from '../../../../core/tree/compact.ts'
import { FAMILY_CARD, type FamilyNode } from '../../../../core/views/family-view.ts'
import { shortLife } from '../../../../core/dates/lifespan.ts'
import { displayName, shortGiven } from '../../../../core/text/names.ts'
import { fitText } from '../../ui/fit-text.ts'
import { gapText } from '../../data/missing.ts'
import { formatNumber } from '../../data/trees.ts'
import DraftBadge from '../proposals/DraftBadge.vue'
import GapBadge from '../research/GapBadge.vue'
import PersonDisc from '../person/PersonDisc.vue'

const props = defineProps<{ node: Omit<FamilyNode, 'level'>; person: CompactPerson | undefined; color: string | undefined; isSelected: boolean; gaps?: string[]; isSpotlit?: boolean; /** Ce que ferait une carte inconnue si on la touchait. Absent : elle ne se touche pas. */ addLabel?: string | undefined; /** Propositions en attente sur cette personne. */ waiting?: number; /** Numéro Sosa, dans l'ascendance. */ sosa?: bigint | undefined; /** Écrit ce numéro au bas de la carte. */ hasSosa?: boolean }>()
defineEmits<{ choose: []; more: []; add: [] }>()

const { width, height } = FAMILY_CARD
const middle = width / 2
const room = width - 10
const MAX_NUMBER = 17
/** Premier texte qui tient, au besoin un peu plus petit plutôt que coupé. */
function fitLine(texts: string[], weight: number, sizes: readonly number[]) {
  for (const size of sizes) {
    const text = fitText(texts, room, `${weight} ${size}px`)
    if (texts.includes(text)) return { text, size }
  }
  const size = sizes.at(-1)!
  return { text: fitText(texts, room, `${weight} ${size}px`), size }
}
/** « né en 1957 » se lit mieux que « ° 1957 » quand il n'y a rien d'autre à dire. */
function lifeOf(life: string, sex: string | undefined) {
  const year = /^° (\d{3,4})$/.exec(life)?.[1]
  return year ? [`${sex === 'F' ? 'née' : sex === 'M' ? 'né' : 'né(e)'} en ${year}`, life] : [life, shortLife(life)]
}
const texts = computed(() => {
  const { given = '', surname = '', life = '', isHidden, sex } = props.person ?? {}
  // « Personne vivante », sur deux lignes.
  if (isHidden) return { given: { text: given.split(' ')[0], size: 13 }, surname: { text: '', size: 12 }, life: given.split(' ')[1] }
  return {
    given: fitLine([given, shortGiven(given), given.split(' ')[0] ?? ''], 500, [13, 12, 11]),
    surname: fitLine([surname.toLocaleUpperCase('fr')], 700, [12, 11, 10]),
    life: fitText(lifeOf(life, sex), room, '400 12px'),
  }
})
/** Numéro d'Aboville au bas de la carte, sinon « par adoption ». Trop long, il garde sa fin : elle distingue les frères et sœurs. */
const tag = computed(() => {
  const number = props.sosa !== undefined && props.hasSosa ? formatNumber(props.sosa) : props.node.number
  if (!number) return props.node.note ? { text: props.node.note, width: 78 } : undefined
  const text = number.length > MAX_NUMBER ? `…${number.slice(1 - MAX_NUMBER)}` : number
  return { text, width: Math.max(26, text.length * 6.4 + 14) }
})
const unknown = computed(() => props.node.relation.split(' '))
const label = computed(() => (props.person ? [displayName(props.person), props.person.life, props.node.relation, props.node.isDraft && 'proposition', props.node.number && `n° ${props.node.number}`, props.sosa !== undefined && `Sosa ${formatNumber(props.sosa)}`].filter(Boolean).join(', ') : ''))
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
    :data-sosa="sosa"
    @click="$emit('choose')"
    @keydown.enter.prevent="$emit('choose')"
    @keydown.space.prevent="$emit('choose')"
  >
    <title>{{ displayName(person) }}</title>
    <rect class="halo" x="-4" y="-4" :width="width + 8" :height="height + 8" rx="16" />
    <rect class="shadow" y="2" :width="width" :height="height" rx="12" />
    <rect class="surface" :width="width" :height="height" rx="12" :stroke-dasharray="node.firstNumber ? '5 5' : undefined" />
    <rect v-if="color" class="band" :width="width" :height="height" rx="12" clip-path="url(#family-band)" :fill="color" />
    <PersonDisc :person="person" :sex="node.sex" :cx="middle" :cy="33" :r="22" />
    <g v-if="node.isRepeated" class="twin" :transform="`translate(${middle + 20} 50)`">
      <title>Présent à plusieurs places</title>
      <circle r="9" /><text text-anchor="middle" dominant-baseline="central" font-size="10">×2</text>
    </g>
    <text class="given" :x="middle" y="72" text-anchor="middle" :style="{ fontSize: `${texts.given.size}px` }">{{ texts.given.text }}</text>
    <text class="surname" :x="middle" y="88" text-anchor="middle" :style="{ fontSize: `${texts.surname.size}px` }">{{ texts.surname.text }}</text>
    <text class="life" :x="middle" :y="person.isHidden ? 88 : 104" text-anchor="middle">{{ texts.life }}</text>
    <g v-if="tag" class="number" :data-number="node.number" :transform="`translate(${middle} ${height + 3})`">
      <rect :x="-tag.width / 2" y="-9" :width="tag.width" height="18" rx="9" /><text text-anchor="middle" dominant-baseline="central">{{ tag.text }}</text>
    </g>
    <DraftBadge v-if="waiting && !node.isDraft" :count="waiting" :x="6" :y="6" />
    <GapBadge v-if="isSpotlit && gaps?.length" :gaps="gaps" :x="width - 6" :y="6" />
  </g>
  <g
    v-else class="tree-card is-unknown" :role="addLabel && 'button'" :tabindex="addLabel ? 0 : undefined" :aria-label="addLabel"
    @click="addLabel && $emit('add')" @keydown.enter.prevent="addLabel && $emit('add')" @keydown.space.prevent="addLabel && $emit('add')"
  >
    <title v-if="addLabel">{{ addLabel }}</title>
    <rect v-if="addLabel" class="halo" x="-4" y="-4" :width="width + 8" :height="height + 8" rx="16" />
    <rect class="surface" x="0.75" y="0.75" :width="width - 1.5" :height="height - 1.5" rx="12" />
    <PersonDisc v-if="!addLabel" :cx="middle" :cy="33" :r="22" />
    <g v-else class="add" :transform="`translate(${middle} 33)`"><circle r="22" /><path d="M-9 0H9M0 -9V9" /></g>
    <text class="life" :x="middle" y="78" text-anchor="middle">{{ unknown[0] }}</text>
    <text class="life" :x="middle" y="94" text-anchor="middle">{{ unknown[1] }}</text>
  </g>
  <g v-if="node.hasMore" class="tree-more" role="button" tabindex="0" aria-label="Afficher la génération suivante" :transform="`translate(${middle} ${height + 27})`" @click="$emit('more')" @keydown.enter.prevent="$emit('more')" @keydown.space.prevent="$emit('more')">
    <title>Afficher la génération suivante</title>
    <circle r="12" /><path d="M-4 -2L0 2L4 -2" />
  </g>
</template>
