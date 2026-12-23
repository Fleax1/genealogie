<script setup lang="ts">
import { computed } from 'vue'
import { isFromClaude, type Clue } from '../../../../core/research/cases.ts'
import { useActs } from '../../data/acts.ts'

/** Un indice d'un dossier d'énigme. */
const props = defineProps<{ treeId: number; clue: Clue }>()
defineEmits<{ edit: [] }>()
const { list } = useActs(() => props.treeId, () => props.clue.actId !== null)
const act = computed(() => list.value?.acts.find(({ id }) => id === props.clue.actId))
</script>

<template>
  <li class="flex items-start gap-2 text-sm">
    <div class="min-w-0 flex-1 pt-1">
      <p class="break-words whitespace-pre-line text-default">{{ clue.text }}</p>
      <p v-if="clue.reference || clue.link || act || isFromClaude(clue)" class="mt-0.5 flex flex-wrap gap-x-3 text-muted">
        <span v-if="clue.reference" class="min-w-0 break-words">{{ clue.reference }}</span>
        <RouterLink v-if="act" :to="{ name: 'act', params: { treeId, actId: act.id } }" class="min-w-0 rounded-sm break-words underline underline-offset-4 hover:text-primary">{{ act.title }}</RouterLink>
        <a v-if="clue.link" :href="clue.link" target="_blank" rel="noopener noreferrer" class="rounded-sm underline underline-offset-4 hover:text-primary">Voir en ligne</a>
        <span v-if="isFromClaude(clue)">Trouvé par Claude</span>
      </p>
    </div>
    <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-pencil" :aria-label="`Modifier l’indice : ${clue.text}`" title="Modifier cet indice" @click="$emit('edit')" />
  </li>
</template>
