<script setup lang="ts">
import { computed } from 'vue'
import { branchOf, formatSosa } from '../../../core/ancestors.ts'
import type { FrontRow } from '../../../core/research.ts'
import { useBranchColors } from '../branch-colors.ts'
import { wantedText } from '../research.ts'
import type { LoadedTree } from '../tree-data.ts'
import PeriodClues from './PeriodClues.vue'
import PersonLink from './PersonLink.vue'

/** Un ancêtre dont un parent manque, et l'acte à chercher d'abord. */
const props = defineProps<{ tree: LoadedTree; row: FrontRow; canEnter: boolean; canDrop: boolean; /** Montre aussi les actes à essayer ensuite. */ isFull?: boolean }>()
defineEmits<{ drop: [] }>()
const { colorOf } = useBranchColors()

const person = computed(() => props.tree.personOf.get(props.row.id))
const act = computed(() => props.row.acts[0])
const others = computed(() => props.row.acts.slice(1).map(({ label, when }) => [label.charAt(0).toLowerCase() + label.slice(1), when].filter(Boolean).join(', ')))
const color = computed(() => colorOf(branchOf(props.row.sosa[0]!)))
const entry = computed(() => ({
  name: 'act-entry', params: { treeId: props.tree.treeId },
  query: { personne: props.row.id, ...(act.value && { sorte: act.value.tag }), ...(act.value?.partnerId !== undefined && { conjoint: act.value.partnerId }) },
}))
</script>

<template>
  <li class="flex gap-3 py-4 first:pt-0 last:pb-0">
    <span class="w-1 shrink-0 rounded-full" :style="{ background: color ?? 'var(--ui-border-accented)' }" aria-hidden="true" />
    <div class="grid min-w-0 flex-1 gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
      <div class="min-w-0">
        <p class="text-xs font-medium text-muted tabular-nums">{{ formatSosa(row.sosa) }}</p>
        <p class="break-words"><PersonLink :tree="tree" :person-id="row.id" /></p>
        <p v-if="person?.life" class="text-sm text-muted tabular-nums">{{ person.life }}</p>
        <p class="text-sm text-default">{{ wantedText(row.wanted) }}</p>
      </div>
      <div class="min-w-0 text-sm">
        <template v-if="act">
          <p class="font-semibold text-highlighted">
            {{ act.label }}<template v-if="act.partnerId !== undefined"> avec <PersonLink :tree="tree" :person-id="act.partnerId" /></template>
          </p>
          <p v-if="act.when" class="mt-0.5 flex items-start gap-1.5 text-default">
            <UIcon name="i-lucide-calendar" class="mt-0.5 size-4 shrink-0 text-muted" />
            <UPopover v-if="act.period" :content="{ align: 'start' }">
              <button type="button" class="cursor-pointer rounded-sm text-left underline decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary" :aria-label="`${act.when} : pourquoi cette période ?`">{{ act.when }}</button>
              <template #content><div class="w-72 p-4" role="group" aria-label="Période probable"><PeriodClues :tree="tree" :period="act.period" /></div></template>
            </UPopover>
            <template v-else>{{ act.when }}</template>
          </p>
          <p v-if="act.where || act.hint" class="mt-0.5 flex items-start gap-1.5 text-default">
            <UIcon name="i-lucide-map-pin" class="mt-0.5 size-4 shrink-0 text-muted" />
            <span v-if="act.where" class="min-w-0 break-words">{{ act.where }}</span>
            <span v-else class="min-w-0 break-words">
              Lieu inconnu. Commence par {{ act.hint!.place }}
              <span class="text-muted">({{ act.hint!.label }}<template v-for="id in act.hint!.personIds" :key="id">{{ ' ' }}<PersonLink :tree="tree" :person-id="id" /></template>)</span>
            </span>
          </p>
          <p v-if="!act.when && !act.where && !act.hint" class="mt-0.5 text-muted">Ni date ni lieu connus pour l’instant.</p>
          <p v-if="act.isRecent" class="mt-1 text-muted">Moins de 75 ans : en France, cet acte se demande à la mairie.</p>
          <p v-if="isFull && others.length > 0" class="mt-1 text-muted">Ensuite : {{ others.join(' ; ') }}.</p>
        </template>
        <p v-else-if="row.stuck === 'read'" class="text-muted">Ses actes connus ont déjà une source. Cherche du côté des frères et sœurs, des témoins ou d’un contrat de mariage.</p>
        <p v-else class="text-muted">Tu as choisi d’ignorer les actes qui restent.</p>
      </div>
      <div class="flex items-start gap-1 sm:justify-end">
        <UButton v-if="canEnter" color="neutral" variant="subtle" icon="i-lucide-file-plus-2" :to="entry">Saisir l’acte</UButton>
        <UButton v-if="canDrop" color="neutral" variant="ghost" icon="i-lucide-bell-off" aria-label="Ne plus chercher ses parents" title="Ne plus chercher ses parents" @click="$emit('drop')" />
      </div>
    </div>
  </li>
</template>
