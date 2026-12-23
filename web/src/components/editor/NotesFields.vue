<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'
import type { NoteInput } from '../../../../core/edit/edit.ts'

/** Notes d'une personne ou d'un événement. */
const notes = defineModel<NoteInput[]>({ required: true })
const list = useTemplateRef('list')

async function add() {
  notes.value.push({ at: null, text: '' })
  await nextTick()
  list.value?.querySelector<HTMLTextAreaElement>('li:last-child textarea')?.focus()
}
</script>

<template>
  <div class="space-y-3">
    <ul v-if="notes.length > 0" ref="list" class="space-y-3">
      <li v-for="(note, position) in notes" :key="position" class="flex items-start gap-2">
        <UTextarea v-model="note.text" class="flex-1" :rows="3" autoresize :maxrows="12" :aria-label="notes.length > 1 ? `Note ${position + 1}` : 'Note'" />
        <UButton color="neutral" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Retirer la note ${position + 1}`" title="Retirer" @click="notes.splice(position, 1)" />
      </li>
    </ul>
    <UButton color="neutral" variant="subtle" size="sm" icon="i-lucide-plus" @click="add">Ajouter une note</UButton>
  </div>
</template>
