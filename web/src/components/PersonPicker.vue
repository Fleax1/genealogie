<script setup lang="ts">
import { ref, watch } from 'vue'
import type { PersonSummary } from '../../../core/trees.ts'
import { api } from '../api.ts'
import { messageOf } from '../trees.ts'

const props = defineProps<{ treeId: number }>()
const emit = defineEmits<{ choose: [person: PersonSummary] }>()

const search = ref('')
const people = ref<PersonSummary[]>()
const error = ref('')
let latest = 0

watch([search, () => props.treeId], async () => {
  const request = ++latest
  try {
    const found = await api.findPeople(props.treeId, search.value)
    // Les réponses peuvent arriver dans le désordre.
    if (request !== latest) return
    people.value = found
    error.value = ''
  } catch (cause) {
    if (request === latest) error.value = messageOf(cause)
  }
}, { immediate: true })
</script>

<template>
  <div class="space-y-3">
    <UInput v-model="search" icon="i-lucide-search" size="lg" class="w-full" placeholder="Prénom ou nom" aria-label="Chercher une personne" autocomplete="off" />
    <UAlert v-if="error" color="error" variant="subtle" :description="error" />
    <p v-else-if="people?.length === 0" class="py-2 text-sm text-muted">Personne ne correspond à cette recherche.</p>
    <ul v-else class="max-h-72 divide-y divide-default overflow-y-auto rounded-lg bg-default ring ring-default">
      <li v-for="person in people" :key="person.id">
        <button
          type="button"
          class="flex w-full cursor-pointer items-baseline justify-between gap-4 px-4 py-2.5 text-left hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none"
          @click="emit('choose', person)"
        >
          <span class="font-medium text-default">{{ person.name }}</span>
          <span class="shrink-0 text-sm text-muted tabular-nums">{{ person.life }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>
