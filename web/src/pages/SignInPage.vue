<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { api } from '../api.ts'
import WelcomeLayout from '../components/WelcomeLayout.vue'
import { messageOf } from '../trees.ts'

const route = useRoute()
const isLeaving = ref(false)
const failure = ref('')

const FEATURES = [
  { icon: 'i-lucide-network', title: 'Voir la famille en arbre', text: 'Ascendance, descendance, roue et liens de parenté se parcourent à la souris ou au doigt.' },
  { icon: 'i-lucide-scroll-text', title: 'Lire chaque fiche', text: 'Dates, lieux, métiers, notes, sources et photos viennent d’un fichier GEDCOM, le format commun des logiciels de généalogie.' },
  { icon: 'i-lucide-users-round', title: 'Partager avec ses proches', text: 'Le propriétaire invite chaque personne, arbre par arbre, et choisit si les personnes vivantes sont visibles.' },
]

/** Google ou le serveur a refusé : le code est dans l'adresse de retour. */
const refusal = computed(() => {
  const { error } = route.query
  if (!error) return ''
  if (error === 'access_denied') return 'Connexion annulée.'
  if (error === 'signup_disabled' || error === 'account_not_linked' || error === 'unable_to_link_account') {
    return 'Ce compte Google n’a pas accès à cette application. Choisis un autre compte.'
  }
  if (error === 'not_invited') return 'Ce compte Google n’est pas invité, ou son invitation a expiré. Vérifie que tu utilises l’adresse invitée, puis demande une nouvelle invitation.'
  if (error === 'account_in_use') return 'Cette adresse est déjà reliée à un autre compte Google. Demande à la personne qui t’a invité de vérifier ton accès.'
  return 'La connexion n’a pas abouti. Réessaie.'
})

async function signIn() {
  isLeaving.value = true
  failure.value = ''
  try {
    // Après Google, retour à la page demandée au départ.
    const { url } = await api.startGoogle(route.query.error ? '/' : route.fullPath)
    location.assign(url)
  } catch (error) {
    failure.value = messageOf(error)
    isLeaving.value = false
  }
}
</script>

<template>
  <WelcomeLayout title="Tes arbres, réunis au même endroit">
    <p class="max-w-prose text-lg text-pretty text-muted">Une application privée pour consulter des arbres généalogiques en famille. L’accès se fait sur invitation, avec un compte Google.</p>
    <UAlert v-if="failure || refusal" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="failure || refusal" />
    <UButton size="xl" color="neutral" variant="outline" :loading="isLeaving" @click="signIn">
      <template #leading>
        <svg v-if="!isLeaving" viewBox="0 0 48 48" class="size-5" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
      </template>
      Se connecter avec Google
    </UButton>
    <p class="max-w-prose text-sm text-muted">L’application ne garde de ton compte Google que ton adresse et son identifiant, pour reconnaître ton invitation.</p>
    <template #more>
      <UContainer as="section" aria-label="Ce que fait l’application" class="grid gap-x-12 gap-y-8 pb-16 md:grid-cols-3">
        <div v-for="feature in FEATURES" :key="feature.title" class="space-y-2">
          <UIcon :name="feature.icon" class="size-6 text-primary" />
          <h2 class="font-semibold text-highlighted">{{ feature.title }}</h2>
          <p class="text-pretty text-muted">{{ feature.text }}</p>
        </div>
      </UContainer>
    </template>
  </WelcomeLayout>
</template>
