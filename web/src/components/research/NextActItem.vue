<script setup lang="ts">
import { computed } from 'vue'
import { branchOf, formatSosa } from '../../../../core/tree/ancestors.ts'
import type { FrontRow, NextAct } from '../../../../core/research/research.ts'
import { useBranchColors } from '../../ui/branch-colors.ts'
import { entryOf, wantedText } from '../../data/research.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import ActToFind from './ActToFind.vue'
import PersonLink from '../person/PersonLink.vue'

/** Un ancêtre dont un parent manque, et l'acte à chercher d'abord. */
const props = defineProps<{ tree: LoadedTree; row: FrontRow; canEnter: boolean; canDrop: boolean; /** Le journal et les énigmes sont à lui. */ canNote: boolean; /** Montre aussi les actes à essayer ensuite. */ isFull?: boolean; /** Dans une colonne étroite, tout s'empile. */ isNarrow?: boolean }>()
defineEmits<{ drop: []; note: [act: NextAct] }>()
const { colorOf } = useBranchColors()

const person = computed(() => props.tree.personOf.get(props.row.id))
const act = computed(() => props.row.acts[0])
const brief = (list: readonly NextAct[]) => list.map(({ label, when, where }) => [label.charAt(0).toLowerCase() + label.slice(1), when, where].filter(Boolean).join(', ')).join(' ; ')
const others = computed(() => props.row.acts.slice(1).map((one) => ({ ...one, where: '' })))
const color = computed(() => colorOf(branchOf(props.row.sosa[0]!)))
</script>

<template>
  <li class="flex gap-3 py-4 first:pt-0 last:pb-0">
    <span class="w-1 shrink-0 rounded-full" :style="{ background: color ?? 'var(--ui-border-accented)' }" aria-hidden="true" />
    <div class="grid min-w-0 flex-1 gap-x-6 gap-y-3" :class="!isNarrow && 'sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]'">
      <div class="min-w-0">
        <p class="text-xs font-medium text-muted tabular-nums">{{ formatSosa(row.sosa) }}</p>
        <p class="break-words"><PersonLink :tree="tree" :person-id="row.id" /></p>
        <p v-if="person?.life" class="text-sm text-muted tabular-nums">{{ person.life }}</p>
        <p class="text-sm text-default">{{ wantedText(row.wanted) }}</p>
      </div>
      <div class="min-w-0 text-sm">
        <ActToFind v-if="act" :tree="tree" :act="act" />
        <p v-else-if="row.stuck === 'searched'" class="text-muted">Tu as déjà tout cherché là où ses actes devraient être. Essaie les communes voisines, ses frères et sœurs, ou les tables décennales.</p>
        <p v-else-if="row.stuck === 'read'" class="text-muted">Ses actes connus ont déjà une source. Cherche du côté des frères et sœurs, des témoins ou d’un contrat de mariage.</p>
        <p v-else class="text-muted">Tu as choisi d’ignorer les actes qui restent.</p>
        <template v-if="isFull">
          <p v-if="others.length > 0" class="mt-1 text-muted">Ensuite : {{ brief(others) }}.</p>
          <p v-if="row.searched" class="mt-1 text-muted">Déjà cherché sans succès : {{ brief(row.searched) }}.</p>
        </template>
      </div>
      <div class="flex items-start gap-1" :class="!isNarrow && 'sm:justify-end'">
        <UButton v-if="canEnter" color="neutral" variant="subtle" icon="i-lucide-file-plus-2" :to="entryOf(tree.treeId, row.id, act)">Saisir l’acte</UButton>
        <UButton v-if="canNote && act" color="neutral" variant="ghost" icon="i-lucide-notebook-pen" aria-label="Noter un registre lu" title="Noter un registre lu" @click="$emit('note', act)" />
        <UButton v-if="canNote" color="neutral" variant="ghost" icon="i-lucide-puzzle" aria-label="Ouvrir une énigme" title="Ouvrir une énigme" :to="{ name: 'cases', params: { treeId: tree.treeId }, query: { personne: row.id, cherche: row.wanted.join(',') } }" />
        <UButton v-if="canDrop" color="neutral" variant="ghost" icon="i-lucide-bell-off" aria-label="Ne plus chercher ses parents" title="Ne plus chercher ses parents" @click="$emit('drop')" />
      </div>
    </div>
  </li>
</template>
