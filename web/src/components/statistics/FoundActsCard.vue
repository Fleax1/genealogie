<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { actsByMonth, SHOWN_MONTHS } from '../../../../core/research/journal.ts'
import type { Cell } from '../../../../core/statistics/stat-views.ts'
import { useJournal } from '../../data/journal.ts'
import { formatNumber, plural } from '../../data/trees.ts'
import StatBars from './StatBars.vue'
import StatCard from './StatCard.vue'

/** Actes saisis dans l'appli, mois après mois. Une activité, pas une donnée de l'arbre : réservé au propriétaire, sans filtre. */
const props = defineProps<{ treeId: number }>()
const router = useRouter()
const { journal, error } = useJournal(() => props.treeId)
const isTable = ref(false)
const TITLE = 'Actes trouvés par mois'
const months = computed(() => actsByMonth(journal.value?.foundAt ?? [], new Date()))
const total = computed(() => journal.value?.foundAt.length ?? 0)
const recent = computed(() => months.value.reduce((sum, { count }) => sum + count, 0))
const bars = computed(() => months.value.map(({ label, short, count }) => ({ label, short, cell: { key: label, title: label, count, noun: 'personne', entries: () => [] } satisfies Cell })))
</script>

<template>
  <StatCard v-model:is-table="isTable" :title="TITLE" help="Actes saisis ou validés dans l’appli. Ceux d’un fichier importé n’ont pas de date de découverte. Les filtres ne changent pas ce cadre." :has-table="recent > 0">
    <p v-if="error" class="text-sm text-error">{{ error }}</p>
    <p v-else-if="journal && total === 0" class="text-sm text-muted">Aucun acte saisi dans l’appli pour l’instant.</p>
    <div v-else-if="journal" class="space-y-4">
      <p class="text-default"><span class="text-3xl font-semibold tracking-tight text-highlighted">{{ formatNumber(recent) }}</span> en {{ SHOWN_MONTHS }} mois<template v-if="total > recent">, {{ plural(total, 'acte') }} depuis le début</template></p>
      <table v-if="isTable" class="w-full text-sm tabular-nums">
        <tbody>
          <tr v-for="{ label, count } in months" :key="label" class="border-b border-default last:border-0">
            <th scope="row" class="py-1.5 text-left font-normal text-default">{{ label }}</th>
            <td class="py-1.5 text-right" :class="count ? 'text-highlighted' : 'text-dimmed'">{{ formatNumber(count) }}</td>
          </tr>
        </tbody>
      </table>
      <StatBars v-else :title="TITLE" :body="{ kind: 'bars', unit: 'acte', bars }" @open="router.push({ name: 'acts', params: { treeId } })" />
    </div>
  </StatCard>
</template>
