<script setup lang="ts">
import { inject, reactive } from 'vue'
import type { Media } from '../../../../core/tree/person-details.ts'
import { mediaUrl } from '../../api.ts'
import { GALLERY, mediaKey } from '../../ui/media-viewer.ts'

defineProps<{ treeId: number; media: Media[] }>()
const { open, broken } = inject(GALLERY, () => ({ open: () => {}, broken: reactive(new Set<string>()) }), true)
</script>

<template>
  <ul v-if="media.length > 0" class="flex flex-wrap gap-2">
    <li v-for="one in media" :key="mediaKey(one)" class="max-w-full">
      <button
        v-if="one.state === 'stored' && one.kind === 'image' && !broken.has(mediaKey(one))"
        type="button"
        class="block size-20 cursor-zoom-in overflow-hidden rounded-md bg-elevated ring ring-default hover:ring-primary focus-visible:outline-2 focus-visible:outline-primary"
        :title="one.title"
        @click="open(one)"
      >
        <img :src="mediaUrl(treeId, one)" :alt="one.title" loading="lazy" decoding="async" class="size-full object-cover" @error="broken.add(mediaKey(one))">
      </button>
      <UButton
        v-else-if="one.state === 'stored' || one.url"
        color="neutral"
        variant="subtle"
        size="sm"
        class="max-w-full"
        :icon="one.url ? 'i-lucide-external-link' : one.kind === 'pdf' ? 'i-lucide-file-text' : 'i-lucide-file-down'"
        :href="one.url ?? mediaUrl(treeId, one)"
        target="_blank"
        rel="noopener noreferrer"
      >
        <span class="truncate">{{ one.title }}<template v-if="broken.has(mediaKey(one))"> (image illisible)</template></span>
      </UButton>
      <p v-else class="flex max-w-full items-center gap-1.5 rounded-md bg-warning/10 px-2.5 py-1.5 text-sm text-default">
        <UIcon name="i-lucide-image-off" class="size-4 shrink-0 text-warning" />
        <span class="min-w-0 break-words">{{ one.title }} : {{ one.state === 'missing' ? 'absent du fichier importé' : 'resté sur l’ordinateur d’origine' }}</span>
      </p>
    </li>
  </ul>
</template>
