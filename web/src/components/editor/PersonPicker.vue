<script setup lang="ts">
import { computed, ref } from 'vue'
import { displayName } from '../../../../core/text/names.ts'
import { searchPeople, type SearchablePerson } from '../../../../core/tree/search.ts'
import { useTreeData } from '../../data/tree-data.ts'

const props = defineProps<{ treeId: number; /** Personne à ne pas proposer. */ except?: number | undefined; /** Recherche de départ. */ start?: string }>()
const emit = defineEmits<{ choose: [person: SearchablePerson] }>()

const RESULT_LIMIT = 20
const search = ref(props.start ?? '')
const { tree, error } = useTreeData(() => props.treeId)
const results = computed(() => tree.value && searchPeople(tree.value.searchIndex(), search.value, RESULT_LIMIT).results.filter(({ person }) => person.id !== props.except))
</script>

<template>
  <div class="space-y-3">
    <UInput v-model="search" icon="i-lucide-search" size="lg" class="w-full" placeholder="Prénom ou nom" aria-label="Chercher une personne" autocomplete="off" />
    <UAlert v-if="error" color="error" variant="subtle" :description="error" />
    <p v-else-if="results?.length === 0" class="py-2 text-sm text-muted">Personne ne correspond à cette recherche.</p>
    <ul v-else class="max-h-72 divide-y divide-default overflow-y-auto rounded-lg bg-default ring ring-default">
      <li v-for="{ person } in results" :key="person.id">
        <button
          type="button"
          class="flex w-full cursor-pointer items-baseline justify-between gap-4 px-4 py-2.5 text-left hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none"
          @click="emit('choose', person)"
        >
          <span class="min-w-0 flex-1">
            <span class="font-medium text-default">{{ displayName(person) }}</span> <span class="text-sm text-muted tabular-nums">{{ person.life }}</span>
          </span>
          <span class="shrink-0 text-sm font-medium text-primary">Choisir</span>
        </button>
      </li>
    </ul>
  </div>
</template>
