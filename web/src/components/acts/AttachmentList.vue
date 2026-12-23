<script setup lang="ts">
import type { Attachments } from '../../../../core/tree/person-details.ts'
import CitationItem from './CitationItem.vue'
import MediaList from './MediaList.vue'
import NoteText from '../person/NoteText.vue'

/** Notes, images et sources d'une information. */
defineProps<{ treeId: number; content: Attachments }>()
</script>

<template>
  <div v-if="content.notes.length + content.media.length + content.citations.length > 0" class="space-y-3">
    <div v-for="(note, position) in content.notes" :key="position" class="space-y-2">
      <NoteText :text="note.text" />
      <CitationItem v-for="(citation, rank) in note.citations" :key="rank" :tree-id="treeId" :citation="citation" />
    </div>
    <MediaList :tree-id="treeId" :media="content.media" />
    <CitationItem v-for="(citation, position) in content.citations" :key="position" :tree-id="treeId" :citation="citation" />
  </div>
</template>
