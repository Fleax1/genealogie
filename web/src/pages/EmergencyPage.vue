<script setup lang="ts">
import { ref } from 'vue'
import { api, ApiError } from '../api.ts'
import WelcomeLayout from '../components/app/WelcomeLayout.vue'

// Le jeton quitte aussitôt l'adresse, donc l'historique du navigateur.
const token = location.hash.slice(1)
history.replaceState(history.state, '', location.pathname)

const isBusy = ref(false)
const failure = ref(token ? '' : 'Ce lien est incomplet. Crées-en un nouveau sur le serveur.')

async function open() {
  isBusy.value = true
  try {
    await api.useEmergencyLink(token)
    location.assign('/')
  } catch (error) {
    failure.value = error instanceof ApiError && error.status === 401
      ? 'Ce lien a déjà servi ou a expiré. Crées-en un nouveau sur le serveur.'
      : 'Le serveur ne répond pas. Réessaie dans un instant.'
    isBusy.value = false
  }
}
</script>

<template>
  <WelcomeLayout title="Accès de secours">
    <p class="max-w-prose text-lg text-pretty text-muted">Ce lien ouvre ton compte sans passer par Google. Il ne sert qu’une fois.</p>
    <UAlert v-if="failure" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="failure" />
    <UButton v-if="token" size="xl" icon="i-lucide-key-round" :loading="isBusy" @click="open">Ouvrir mon compte</UButton>
  </WelcomeLayout>
</template>
