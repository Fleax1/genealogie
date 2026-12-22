<script setup lang="ts">
import type { CompactPerson } from '../../../core/compact.ts'
import { displayName } from '../../../core/names.ts'

defineProps<{ treeId: number; people: CompactPerson[]; roleOf?: (person: CompactPerson) => string }>()
</script>

<template>
  <ul class="space-y-1">
    <li v-for="person in people" :key="person.id">
      <RouterLink
        :to="{ name: 'person', params: { treeId, personId: person.id } }"
        class="-mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
      >
        <span class="min-w-0 flex-1">
          <span v-if="roleOf" class="block text-xs text-muted">{{ roleOf(person) }}</span>
          <span class="font-medium break-words text-highlighted">{{ displayName(person) }}</span>
          <span v-if="person.life" class="block text-sm text-muted tabular-nums">{{ person.life }}</span>
        </span>
        <UIcon name="i-lucide-chevron-right" class="size-4 shrink-0 text-dimmed" />
      </RouterLink>
    </li>
  </ul>
</template>
