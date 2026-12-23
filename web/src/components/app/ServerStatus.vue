<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { HealthReport } from '../../../../core/app.ts'

type ServerState = 'checking' | 'ok' | 'storage-error' | 'unreachable'

const messages = {
  checking: { dot: 'bg-accented', title: 'Vérification du serveur…' },
  ok: { dot: 'bg-success', title: 'Le serveur répond et le dossier de données est accessible.' },
  'storage-error': {
    dot: 'bg-error',
    title: 'Le serveur répond, mais il ne peut pas écrire dans le dossier de données.',
  },
  unreachable: { dot: 'bg-error', title: 'Le serveur ne répond pas.' },
} as const

const state = ref<ServerState>('checking')

onMounted(async () => {
  try {
    const response = await fetch('/api/health')
    const report = (await response.json()) as HealthReport
    state.value = report.storage === 'ok' ? 'ok' : 'storage-error'
  } catch {
    state.value = 'unreachable'
  }
})
</script>

<template>
  <p role="status" class="inline-flex items-center gap-3 rounded-lg bg-elevated px-4 py-2.5 text-sm text-toned">
    <span class="size-2 shrink-0 rounded-full" :class="messages[state].dot" />
    {{ messages[state].title }}
  </p>
</template>
