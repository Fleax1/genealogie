<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { isDraftId } from '../../../core/drafts.ts'
import { displayName } from '../../../core/names.ts'
import type { SearchablePerson } from '../../../core/search.ts'

/** Carte à cliquer pour ouvrir une fiche. */
const props = defineProps<{ treeId: number; person: SearchablePerson; role?: string; sosa?: string | undefined; /** Personne ou lien que Claude propose. */ isDraft?: boolean }>()
defineEmits<{ review: [] }>()
/** Sans fiche à ouvrir, elle montre sa proposition. */
const hasSheet = computed(() => !isDraftId(props.person.id))
const isBroken = ref(false)
watch(() => props.person.portrait, () => {
  isBroken.value = false
})
</script>

<template>
  <component
    :is="hasSheet ? RouterLink : 'button'" v-bind="hasSheet ? { to: { name: 'person', params: { treeId, personId: person.id } } } : { type: 'button' }"
    class="group flex h-full items-center gap-3 rounded-lg bg-default px-3 py-2.5 transition-shadow hover:bg-primary/5 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-primary"
    :class="[isDraft ? 'draft-box' : 'ring ring-default hover:ring-primary', !hasSheet && 'w-full cursor-pointer text-left']" @click="!hasSheet && $emit('review')"
  >
    <img v-if="person.portrait && !isBroken" :src="person.portrait" alt="" loading="lazy" decoding="async" class="size-11 shrink-0 rounded-full object-cover" @error="isBroken = true">
    <span v-else class="grid size-9 shrink-0 place-items-center rounded-full bg-elevated text-muted group-hover:bg-primary/10 group-hover:text-primary">
      <UIcon name="i-lucide-user-round" class="size-5" />
    </span>
    <span class="min-w-0 flex-1">
      <span v-if="role" class="block text-xs text-muted">{{ role }}<template v-if="isDraft">, proposition de Claude</template></span>
      <span class="font-medium break-words text-primary group-hover:underline">{{ displayName(person) }}</span>
      <span v-if="person.life" class="block text-sm text-muted tabular-nums">{{ person.life }}</span>
      <span v-if="sosa" class="block text-xs font-medium text-muted tabular-nums">{{ sosa }}</span>
    </span>
    <UIcon name="i-lucide-arrow-right" class="size-4 shrink-0 text-dimmed group-hover:text-primary" />
  </component>
</template>
