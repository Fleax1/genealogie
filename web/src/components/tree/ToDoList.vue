<script setup lang="ts">
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { isImpossible } from '../../../../core/research/checks.ts'
import { displayName } from '../../../../core/text/names.ts'
import { canPropose } from '../../../../core/sharing/sharing.ts'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import { useChecks } from '../../data/checks.ts'
import { useDuplicates } from '../../data/duplicates.ts'
import { useResearch } from '../../data/research.ts'
import { formatNumber, plural } from '../../data/trees.ts'

/** Accueil d'un arbre : tout ce qui attend, en une ligne chacun. Une ligne vide n'est pas montrée : son écran reste dans le menu. */
const props = defineProps<{ summary: TreeSummary }>()
const treeId = () => props.summary.id
const { split: checks } = useChecks(treeId)
const { split: duplicates } = useDuplicates(treeId)
const { tree, front } = useResearch(treeId)

interface Row { count: number; title: string; text: string; to: RouteLocationRaw }
const row = (count: number, title: string, text: string, name: string): Row[] => (count > 0 ? [{ count, title, text, to: { name, params: { treeId: props.summary.id } } }] : [])
const both = (parts: string[]) => parts.filter(Boolean).join(' et ')

const checkText = computed(() => {
  const open = checks.value?.open ?? []
  const count = open.filter(({ rule }) => isImpossible(rule)).length
  return both([count > 0 ? plural(count, 'point impossible', 'points impossibles') : '', open.length > count ? plural(open.length - count, 'cas rare', 'cas rares') : ''])
})
const duplicateText = computed(() => {
  const open = duplicates.value?.open ?? []
  if (open.length === 1) return `${displayName(tree.value?.personOf.get(open[0]!.personIds[0]))}, peut-être deux fiches`
  const likely = open.filter(({ isLikely }) => isLikely).length
  return both([likely > 0 ? plural(likely, 'doublon probable', 'doublons probables') : '', open.length > likely ? plural(open.length - likely, 'doublon possible', 'doublons possibles') : ''])
})
const rows = computed(() => [
  ...(canPropose(props.summary.access)
    ? row(props.summary.proposals, 'Tes propositions', 'En attente de validation', 'proposals')
    : row(props.summary.proposals, 'Propositions', 'À valider ou à refuser', 'proposals')),
  ...row(checks.value?.open.length ?? 0, 'Incohérences', checkText.value, 'checks'),
  ...row(duplicates.value?.open.length ?? 0, 'Doublons', duplicateText.value, 'duplicates'),
  ...row(front.value?.rows.length ?? 0, 'Ancêtres à remonter', 'Un de leurs parents est inconnu', 'research'),
])
</script>

<template>
  <section v-if="rows.length > 0" aria-labelledby="to-do-title">
    <h2 id="to-do-title" class="mb-2.5 text-lg font-bold tracking-tight text-highlighted">À faire</h2>
    <ul class="divide-y divide-default rounded-xl bg-default ring ring-default">
      <li v-for="one in rows" :key="one.title">
        <RouterLink :to="one.to" class="group flex min-h-15 items-center gap-3 px-3.5 py-2 focus-visible:outline-2 focus-visible:outline-primary">
          <span class="grid h-9 min-w-9 shrink-0 place-items-center rounded-lg bg-primary/12 px-1.5 font-bold text-primary tabular-nums">{{ formatNumber(one.count) }}</span>
          <span class="min-w-0 flex-1">
            <span class="block font-semibold text-highlighted group-hover:text-primary">{{ one.title }}</span>
            <span class="block text-sm break-words text-muted">{{ one.text }}</span>
          </span>
          <UIcon name="i-lucide-chevron-right" class="size-4.5 shrink-0 text-dimmed" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>
