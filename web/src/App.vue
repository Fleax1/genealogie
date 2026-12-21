<script setup lang="ts">
import { fr } from '@nuxt/ui/locale'
import { onMounted, ref } from 'vue'
import { APP_NAME, type HealthReport } from '../../core/app.ts'
import PedigreeIllustration from './PedigreeIllustration.vue'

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
  <UApp :locale="fr">
    <div class="flex min-h-dvh flex-col">
      <header class="border-b border-default">
        <UContainer class="flex h-16 items-center gap-3">
          <img src="/favicon.svg" alt="" class="size-7">
          <span class="font-semibold tracking-tight text-highlighted">{{ APP_NAME }}</span>
        </UContainer>
      </header>

      <UContainer
        as="main"
        class="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[5fr_6fr] lg:gap-16"
      >
        <div class="space-y-6">
          <h1 class="text-4xl font-semibold tracking-tight text-balance text-highlighted sm:text-5xl">
            Tes arbres, réunis au même endroit
          </h1>
          <p class="max-w-prose text-lg text-pretty text-muted">
            Aucun arbre pour l’instant. L’import des fichiers GEDCOM arrive dans un prochain lot.
          </p>
          <p
            role="status"
            class="inline-flex items-center gap-3 rounded-lg bg-elevated px-4 py-2.5 text-sm text-toned"
          >
            <span class="size-2 shrink-0 rounded-full" :class="messages[state].dot" />
            {{ messages[state].title }}
          </p>
        </div>
        <PedigreeIllustration />
      </UContainer>
    </div>
  </UApp>
</template>
