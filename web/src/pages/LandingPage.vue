<script setup lang="ts">
import WelcomeLayout from '../components/app/WelcomeLayout.vue'
import { PRESENTATION } from '../ui/presentation.ts'

/** Accueil de qui n'est pas connecté. Google demande qu'il décrive l'application sans passer par la connexion. */
const { title, intro, sections, account, privacy, signIn } = PRESENTATION
</script>

<template>
  <WelcomeLayout :title="title">
    <template #action><UButton color="neutral" variant="outline" :to="{ name: 'sign-in' }">{{ signIn.label }}</UButton></template>
    <p class="max-w-prose text-lg text-pretty text-muted">{{ intro }}</p>
    <template #more>
      <UContainer as="section" aria-label="Ce que fait l’application" class="grid gap-x-12 gap-y-8 pb-12 md:grid-cols-3">
        <div v-for="section in sections" :key="section.title" class="space-y-2">
          <UIcon :name="section.icon" class="size-6 text-primary" />
          <h2 class="font-semibold text-highlighted">{{ section.title }}</h2>
          <p class="text-pretty text-muted">{{ section.text }}</p>
        </div>
      </UContainer>
      <UContainer as="section" aria-labelledby="account-title" class="pb-16">
        <h2 id="account-title" class="font-semibold text-highlighted">{{ account.title }}</h2>
        <p class="mt-2 max-w-prose text-pretty text-muted">
          {{ account.text }}
          <RouterLink :to="privacy.path" class="text-primary underline underline-offset-4">Lire la politique de confidentialité</RouterLink>
        </p>
      </UContainer>
    </template>
  </WelcomeLayout>
</template>
