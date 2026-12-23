<script setup lang="ts">
import { computed } from 'vue'
import type { ImportJob, ImportStep } from '../../../../core/tree/trees.ts'
import { formatNumber } from '../../data/trees.ts'

const props = defineProps<{ job: Extract<ImportJob, { state: 'queued' | 'running' }>; uploadRatio?: number }>()

const LABELS: Record<ImportStep, string> = {
  receiving: 'Envoi du fichier',
  reading: 'Lecture du fichier',
  comparing: 'Comparaison avec l’arbre en place',
  media: 'Copie des images',
  saving: 'Enregistrement de l’arbre',
}

const view = computed(() => {
  const { job } = props
  if (job.state === 'queued') return { label: 'En attente de la fin d’un autre import', value: null, detail: '' }
  if (job.step === 'receiving') {
    const value = props.uploadRatio === undefined ? null : Math.round(props.uploadRatio * 100)
    return { label: LABELS.receiving, value, detail: value === null ? '' : `${value} %` }
  }
  if (!job.total) return { label: LABELS[job.step], value: null, detail: '' }
  const done = job.done ?? 0
  return {
    label: LABELS[job.step],
    value: Math.round((done / job.total) * 100),
    detail: job.step === 'media' ? `${formatNumber(done)} sur ${formatNumber(job.total)}` : `${Math.round((done / job.total) * 100)} %`,
  }
})
</script>

<template>
  <div class="space-y-2">
    <div class="flex justify-between gap-4 text-sm">
      <span class="text-default">{{ view.label }}…</span>
      <span class="text-muted tabular-nums">{{ view.detail }}</span>
    </div>
    <UProgress :model-value="view.value" :aria-label="view.label" />
  </div>
</template>
