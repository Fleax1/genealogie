<script setup lang="ts">
import { fr } from '@nuxt/ui/locale'
import { onMounted, ref } from 'vue'
import { APP_NAME, type HealthReport } from '../../core/app.ts'

type ServerState = 'checking' | 'ok' | 'storage-error' | 'unreachable'

const messages = {
  checking: { color: 'neutral', title: 'Vérification du serveur…' },
  ok: { color: 'success', title: 'Le serveur répond et le dossier de données est accessible.' },
  'storage-error': {
    color: 'error',
    title: 'Le serveur répond, mais il ne peut pas écrire dans le dossier de données.',
  },
  unreachable: { color: 'error', title: 'Le serveur ne répond pas.' },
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
  <UApp :locale="fr">
    <UContainer as="main" class="max-w-2xl space-y-6 py-12">
      <h1 class="text-3xl font-bold text-highlighted">{{ APP_NAME }}</h1>
      <p class="text-muted">
        Aucun arbre pour l’instant. L’import des fichiers GEDCOM arrive dans un prochain lot.
      </p>
      <UAlert
        role="status"
        variant="subtle"
        :color="messages[state].color"
        :title="messages[state].title"
      />
    </UContainer>
  </UApp>
</template>
