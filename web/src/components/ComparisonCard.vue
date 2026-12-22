<script setup lang="ts">
import { computed } from 'vue'
import { themeFigures, type Figure } from '../stat-views.ts'
import { SMALL_COUNT, type Source, type Theme } from '../statistics.ts'
import StatCard from './StatCard.vue'

/** Les mêmes chiffres pour les deux sélections, l'un à côté de l'autre. */
const props = defineProps<{ theme: Theme; first: Source; second: Source }>()
const rows = computed(() => {
  const [a, b] = [themeFigures(props.theme, props.first), themeFigures(props.theme, props.second)]
  return a.flatMap(({ title, figures }, rank) => {
    const others = b[rank]!.figures
    const labels = [...new Set([...figures, ...others].map(({ label }) => label))]
    const find = (list: readonly Figure[], label: string) => list.find((figure) => figure.label === label)
    return labels.map((label) => ({ key: `${title}.${label}`, title: labels.length > 1 || label !== 'Médiane' ? `${title} : ${label.charAt(0).toLowerCase()}${label.slice(1)}` : `${title}, médiane`, values: [find(figures, label), find(others, label)] }))
  })
})
</script>

<template>
  <StatCard title="Comparaison en bref" help="L’effectif est sous chaque valeur. Deux petits effectifs ne permettent pas de conclure.">
    <table class="w-full table-fixed text-sm">
      <thead>
        <tr class="border-b border-default text-muted">
          <th class="py-2 text-left font-medium">Mesure</th>
          <th v-for="letter in ['A', 'B']" :key="letter" class="w-[29%] py-2 pl-2 text-right font-medium"><span class="sr-only">Sélection </span>{{ letter }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key" class="border-b border-default align-top last:border-0">
          <th scope="row" class="py-2 text-left font-normal text-default">{{ row.title }}</th>
          <td v-for="(figure, rank) in row.values" :key="rank" class="py-2 pl-2 text-right">
            <template v-if="figure">
              <span class="block font-semibold break-words text-highlighted">{{ figure.value }}</span>
              <span class="block text-xs" :class="figure.count < SMALL_COUNT ? 'text-warning' : 'text-muted'">{{ figure.detail }}</span>
            </template>
            <span v-else class="text-dimmed">–</span>
          </td>
        </tr>
      </tbody>
    </table>
  </StatCard>
</template>
