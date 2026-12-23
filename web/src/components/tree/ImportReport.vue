<script setup lang="ts">
import { computed } from 'vue'
import type { ImportReport } from '../../../../core/tree/trees.ts'
import { formatNumber, plural } from '../../data/trees.ts'

const props = defineProps<{ report: ImportReport }>()

interface Check {
  label: string
  count: number
  help: string
  details?: string[]
}

/** Points à regarder, du plus gênant au moins gênant. Un compteur à zéro est une bonne nouvelle et reste affiché. */
const checks = computed((): Check[] => {
  const { links, loops, dates, unknownTags, lines, media } = props.report
  return [
    { label: 'Lignes illisibles', count: lines.unreadable, help: 'Conservées telles quelles.' },
    {
      label: 'Dates non comprises',
      count: dates.notUnderstood.reduce((sum, { count }) => sum + count, 0),
      help: 'Le texte est conservé, mais ces dates ne servent pas aux calculs.',
      details: dates.notUnderstood.map(({ shape, count, firstLine }) => `${shape} : ${plural(count, 'fois', 'fois')}, dès la ligne ${firstLine}`),
    },
    { label: 'Liens cassés', count: links.broken, help: 'Ils visent une fiche absente du fichier.' },
    { label: 'Liens d’un seul côté', count: links.oneSided, help: 'La personne ou la famille ne cite pas l’autre. Le lien est gardé.' },
    { label: 'Identifiants en double', count: links.duplicateIds, help: 'Les liens visent la première fiche.' },
    { label: 'Boucles de filiation', count: loops.count, help: 'Des personnes sont leurs propres ancêtres.' },
    { label: 'Images absentes du fichier', count: media.missing ?? media.files - media.external, help: 'Citées par l’arbre, mais non jointes.' },
    { label: 'Images hébergées ailleurs', count: media.external, help: 'Elles restent à leur adresse d’origine.' },
    { label: 'Fichiers joints jamais cités', count: media.unused ?? 0, help: 'Ils restent dans le fichier d’origine.' },
    {
      label: 'Tags inconnus',
      count: unknownTags.length,
      help: 'Conservés avec leur contenu.',
      details: unknownTags.map(({ path, count, firstLine }) => `${path} : ${plural(count, 'fois', 'fois')}, dès la ligne ${firstLine}`),
    },
  ]
})
const problems = computed(() => checks.value.filter(({ count }) => count > 0))
const clean = computed(() => checks.value.filter(({ count }) => count === 0))
const software = computed(() => [props.report.source.id ?? 'non indiqué', props.report.source.version].filter(Boolean).join(', version '))
const size = computed(() => `${(props.report.fileSize / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`)
</script>

<template>
  <div class="space-y-6">
    <dl class="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
      <div class="flex justify-between gap-4"><dt class="text-muted">Fichier</dt><dd class="truncate text-default" :title="report.fileName">{{ report.fileName }}</dd></div>
      <div class="flex justify-between gap-4"><dt class="text-muted">Taille</dt><dd class="text-default">{{ size }}</dd></div>
      <div class="flex justify-between gap-4"><dt class="text-muted">Format</dt><dd class="text-default">{{ report.format }}, GEDCOM {{ report.version ?? 'sans version' }}, {{ report.encoding }}</dd></div>
      <div class="flex justify-between gap-4"><dt class="text-muted">Logiciel</dt><dd class="truncate text-default">{{ software }}</dd></div>
      <div class="flex justify-between gap-4"><dt class="text-muted">Lignes lues</dt><dd class="text-default tabular-nums">{{ formatNumber(report.lines.total) }}</dd></div>
      <div class="flex justify-between gap-4"><dt class="text-muted">Dates lues</dt><dd class="text-default tabular-nums">{{ formatNumber(report.dates.total) }}</dd></div>
    </dl>

    <p v-if="report.reimport" class="text-sm text-default">
      Par rapport à l’import précédent : {{ plural(report.reimport.kept, 'personne retrouvée', 'personnes retrouvées') }},
      {{ plural(report.reimport.added, 'nouvelle') }}, {{ plural(report.reimport.removed, 'disparue') }}.
    </p>

    <UAlert v-for="warning in report.warnings" :key="warning" color="warning" variant="subtle" icon="i-lucide-triangle-alert" :description="warning" />

    <ul v-if="problems.length > 0" class="divide-y divide-default rounded-lg bg-default ring ring-default">
      <li v-for="check in problems" :key="check.label" class="px-4 py-3">
        <div class="flex items-baseline justify-between gap-4">
          <span class="font-medium text-default">{{ check.label }}</span>
          <span class="font-semibold text-warning tabular-nums">{{ formatNumber(check.count) }}</span>
        </div>
        <p class="text-sm text-muted">{{ check.help }}</p>
        <details v-if="check.details" class="mt-1 text-sm">
          <summary class="cursor-pointer text-primary">Voir le détail</summary>
          <ul class="mt-2 max-h-60 space-y-1 overflow-y-auto font-mono text-xs break-all text-toned">
            <li v-for="detail in check.details" :key="detail">{{ detail }}</li>
          </ul>
        </details>
      </li>
    </ul>

    <p v-if="clean.length > 0" class="flex items-start gap-2 text-sm text-muted">
      <UIcon name="i-lucide-circle-check" class="mt-0.5 size-4 shrink-0 text-success" />
      <span>Rien à signaler pour : {{ clean.map(({ label }) => label.toLowerCase()).join(', ') }}.</span>
    </p>
  </div>
</template>
