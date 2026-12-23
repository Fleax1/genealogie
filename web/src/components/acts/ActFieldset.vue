<script setup lang="ts">
import { computed, useId } from 'vue'
import type { ActFields } from '../../../../core/edit/acts.ts'
import { searchKey } from '../../../../core/text/text.ts'

/** Où se trouve l'acte, et ce qu'il dit. */
const props = defineProps<{ repositories: readonly string[]; /** Titre proposé si le champ reste vide. */ suggestion?: string }>()
const fields = defineModel<ActFields>({ required: true })
const listId = useId()
const choices = computed(() => props.repositories.filter((one) => searchKey(one).includes(searchKey(fields.value.repository)) && one !== fields.value.repository).slice(0, 8))
</script>

<template>
  <div class="grid gap-4 sm:grid-cols-6">
    <UFormField label="Titre" class="sm:col-span-6" :help="suggestion && !fields.title ? 'Laisse vide pour garder le titre proposé.' : undefined">
      <UInput v-model="fields.title" size="lg" class="w-full" autocomplete="off" :placeholder="suggestion" />
    </UFormField>
    <UFormField label="Dépôt" class="sm:col-span-4">
      <UInput v-model="fields.repository" size="lg" class="w-full" autocomplete="off" :list="listId" placeholder="Archives départementales, mairie…" />
      <datalist :id="listId"><option v-for="one in choices" :key="one" :value="one" /></datalist>
    </UFormField>
    <UFormField label="Cote" class="sm:col-span-2"><UInput v-model="fields.callNumber" size="lg" class="w-full" autocomplete="off" /></UFormField>
    <UFormField label="Registre" class="sm:col-span-4"><UInput v-model="fields.register" size="lg" class="w-full" autocomplete="off" placeholder="Mariages 1801-1805" /></UFormField>
    <UFormField label="Numéro de vue" class="sm:col-span-2"><UInput v-model="fields.view" size="lg" class="w-full" autocomplete="off" /></UFormField>
    <UFormField label="Lien" class="sm:col-span-6"><UInput v-model="fields.link" size="lg" class="w-full" autocomplete="off" inputmode="url" placeholder="https://" /></UFormField>
    <UFormField label="Transcription" class="sm:col-span-6"><UTextarea v-model="fields.transcription" size="lg" class="w-full" :rows="4" autoresize :maxrows="24" /></UFormField>
  </div>
</template>
