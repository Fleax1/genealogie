<script lang="ts">
const PAGE = 60
/** Nombre de lignes affichées, par arbre : revenir d'une fiche retrouve la liste comme elle était. */
const shownCounts = new Map<number, number>()
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BRANCH_LABELS, BRANCHES, branchOf, formatSosa, type Branch } from '../../../core/tree/ancestors.ts'
import { frontTest, readingFor } from '../../../core/research/research.ts'
import { canEdit, canModify } from '../../../core/sharing/sharing.ts'
import MissingTree from '../components/research/MissingTree.vue'
import NextActItem from '../components/research/NextActItem.vue'
import PersonLink from '../components/person/PersonLink.vue'
import ReadingEditor from '../components/research/ReadingEditor.vue'
import ResearchTabs from '../components/research/ResearchTabs.vue'
import { todayText, useJournal, type ReadingTarget } from '../data/journal.ts'
import { useResearch, wantedText } from '../data/research.ts'
import { useTreeData } from '../data/tree-data.ts'
import { formatNumber, plural, summaryOf } from '../data/trees.ts'

/** Tous les ancêtres directs dont un parent manque, avec l'acte à chercher. */
const route = useRoute()
const router = useRouter()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { error, reload } = useTreeData(() => treeId)
const { tree, front, setDropped } = useResearch(() => treeId)
const { isMine } = useJournal(() => treeId)
const target = ref<ReadingTarget>()

// Les filtres sont dans l'adresse : ils survivent à un aller-retour vers une fiche.
const query = ref(String(route.query.q ?? ''))
const branch = ref<Branch | 'all'>(BRANCHES.find((one) => one === route.query.branche) ?? 'all')
const branches = [{ value: 'all', label: 'Toutes les branches' }, ...BRANCHES.map((value) => ({ value, label: BRANCH_LABELS[value] }))]
const shown = ref(shownCounts.get(treeId) ?? PAGE)
watch(shown, (count) => shownCounts.set(treeId, count))
watch([query, branch], ([q, own]) => {
  shown.value = PAGE
  return router.replace({ query: { ...(q.trim() && { q }), ...(own !== 'all' && { branche: own }) } })
})

const rows = computed(() => {
  if (!tree.value || !front.value) return []
  const isFound = frontTest(tree.value, query.value)
  return front.value.rows.filter((row) => (branch.value === 'all' || row.sosa.some((sosa) => branchOf(sosa) === branch.value)) && isFound(row))
})
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex-1 space-y-6 py-8 sm:py-10">
    <ResearchTabs :tree-id="treeId" />
    <div>
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Prochains actes à trouver</h1>
      <p class="mt-1 max-w-prose text-muted">Tes ancêtres directs dont un parent est inconnu, et l’acte qui a le plus de chances de le nommer. Le premier proposé est celui dont la date et le lieu sont les mieux connus.</p>
    </div>
    <UAlert v-if="error && !tree" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: reload }]" />
    <p v-else-if="summary.import && !summary.root" class="text-default">
      Choisis d’abord l’individu racine sur l’<RouterLink :to="{ name: 'tree', params: { treeId } }" class="text-primary underline underline-offset-4">accueil de l’arbre</RouterLink> : la liste part de lui.
    </p>
    <template v-else-if="tree && front">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <UInput v-model="query" icon="i-lucide-search" size="lg" class="w-full sm:w-80" placeholder="Nom ou commune" aria-label="Filtrer par nom ou commune" autocomplete="off" />
        <USelect v-model="branch" :items="branches" size="lg" class="w-full sm:w-52" aria-label="Branche" />
        <p class="text-sm text-muted tabular-nums" role="status">{{ plural(rows.length, 'ancêtre') }}</p>
      </div>
      <p v-if="rows.length === 0" class="text-muted">{{ front.rows.length > 0 ? 'Aucun ancêtre ne correspond à ces filtres.' : 'Aucun parent à chercher pour l’instant.' }}</p>
      <ul v-else class="divide-y divide-default rounded-xl bg-default p-5 ring ring-default" aria-label="Prochains actes à trouver">
        <NextActItem
          v-for="row in rows.slice(0, shown)" :key="row.id" :tree="tree" :row="row" is-full
          :can-enter="canModify(summary.access)" :can-drop="canEdit(summary.access)" :can-note="isMine"
          @drop="setDropped(row.id, row.wanted, true)" @note="target = { reading: readingFor($event, row.id, todayText()) }"
        />
      </ul>
      <div v-if="rows.length > shown" class="text-center">
        <UButton color="neutral" variant="subtle" size="lg" @click="shown += PAGE">Afficher la suite ({{ formatNumber(shown) }} sur {{ formatNumber(rows.length) }})</UButton>
      </div>

      <section v-if="front.dropped.length > 0" aria-labelledby="dropped-title" class="rounded-xl bg-default p-5 ring ring-default">
        <h2 id="dropped-title" class="text-lg font-semibold text-highlighted">Écartés des recherches</h2>
        <p class="text-sm text-muted">Tu as choisi d’ignorer leurs parents, ici ou dans « Lacunes ».</p>
        <ul class="mt-4 divide-y divide-default">
          <li v-for="{ id, sosa, fields } in front.dropped" :key="id" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
            <p class="min-w-0 break-words"><PersonLink :tree="tree" :person-id="id" /> <span class="text-sm text-muted">{{ formatSosa(sosa) }}. {{ wantedText(fields) }}</span></p>
            <UButton v-if="canEdit(summary.access)" color="neutral" variant="ghost" icon="i-lucide-undo-2" @click="setDropped(id, fields, false)">Chercher à nouveau</UButton>
          </li>
        </ul>
      </section>
      <ReadingEditor v-if="isMine" v-model:target="target" :tree="tree" />
    </template>
    <p v-else class="appear-late py-8 text-center text-muted" role="status">{{ summary.import ? 'Chargement de l’arbre…' : 'Cet arbre est vide.' }}</p>
  </UContainer>
</template>
