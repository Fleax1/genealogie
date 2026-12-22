<script setup lang="ts">
import { computed } from 'vue'
import { isWebAddress } from '../../../core/acts.ts'
import type { Citation } from '../../../core/person-details.ts'
import { useTrees } from '../trees.ts'
import MediaList from './MediaList.vue'
import NoteText from './NoteText.vue'

const props = defineProps<{ treeId: number; citation: Citation }>()
const facts = computed(() => {
  const { author, publication, repository, register, view, quality } = props.citation
  return [
    { label: 'Auteur', value: author },
    { label: 'Publication', value: publication },
    { label: 'Dépôt', value: repository },
    { label: 'Registre', value: register },
    { label: 'Vue', value: view },
    { label: 'Fiabilité', value: quality },
  ].filter(({ value }) => value)
})
/** Un acte entier nomme tout le monde : il n'est pas pour qui les personnes vivantes sont masquées. */
const { trees } = useTrees()
const mayOpen = computed(() => props.citation.actId !== undefined && trees.value.some(({ id, access }) => id === props.treeId && access.seesLiving))
/** Un fichier importé peut contenir n'importe quelle adresse. */
const link = computed(() => (isWebAddress(props.citation.link ?? '') ? props.citation.link : undefined))
const hasMore = computed(() => mayOpen.value || link.value || facts.value.length > 0 || props.citation.text || props.citation.notes.length > 0)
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
        <p v-if="mayOpen || link" class="flex flex-wrap gap-2">
          <UButton v-if="mayOpen" color="neutral" variant="subtle" size="sm" icon="i-lucide-file-text" :to="{ name: 'act', params: { treeId, actId: citation.actId } }">Ouvrir l’acte</UButton>
          <UButton v-if="link" color="neutral" variant="ghost" size="sm" icon="i-lucide-external-link" :href="link" target="_blank" rel="noopener noreferrer">Voir en ligne</UButton>
        </p>
        <blockquote v-if="citation.text"><NoteText :text="citation.text" /></blockquote>
        <NoteText v-for="(note, position) in citation.notes" :key="position" :text="note" />
      </div>
    </component>
    <MediaList :tree-id="treeId" :media="citation.media" class="ml-6" />
  </div>
</template>
