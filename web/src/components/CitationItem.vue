<script setup lang="ts">
import { computed } from 'vue'
import type { Citation } from '../../../core/person-details.ts'
import MediaList from './MediaList.vue'
import NoteText from './NoteText.vue'

const props = defineProps<{ treeId: number; citation: Citation }>()
const facts = computed(() => {
  const { author, publication, repository, quality } = props.citation
  return [
    { label: 'Auteur', value: author },
    { label: 'Publication', value: publication },
    { label: 'Dépôt', value: repository },
    { label: 'Fiabilité', value: quality },
  ].filter(({ value }) => value)
})
const hasMore = computed(() => facts.value.length > 0 || props.citation.text || props.citation.notes.length > 0)
</script>

<template>
  <div class="space-y-2 text-sm">
    <component :is="hasMore ? 'details' : 'div'" class="group">
      <component :is="hasMore ? 'summary' : 'p'" class="flex items-start gap-2" :class="hasMore && 'cursor-pointer list-none rounded-sm [&::-webkit-details-marker]:hidden'">
        <UIcon name="i-lucide-book-open-text" class="mt-0.5 size-4 shrink-0 text-dimmed" />
        <span class="min-w-0 break-words">
          <span class="text-default">{{ citation.title }}</span><span v-if="citation.page" class="text-muted">, {{ citation.page }}</span>
        </span>
        <UIcon v-if="hasMore" name="i-lucide-chevron-down" class="mt-0.5 size-4 shrink-0 text-dimmed transition-transform group-open:rotate-180" />
      </component>
      <div v-if="hasMore" class="mt-2 ml-6 space-y-2 border-l-2 border-default pl-3">
        <dl v-if="facts.length > 0" class="space-y-1">
          <div v-for="fact in facts" :key="fact.label"><dt class="inline text-muted">{{ fact.label }} : </dt><dd class="inline break-words text-default">{{ fact.value }}</dd></div>
        </dl>
        <blockquote v-if="citation.text"><NoteText :text="citation.text" /></blockquote>
        <NoteText v-for="(note, position) in citation.notes" :key="position" :text="note" />
      </div>
    </component>
    <MediaList :tree-id="treeId" :media="citation.media" class="ml-6" />
  </div>
</template>
