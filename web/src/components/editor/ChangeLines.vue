<script setup lang="ts">
import type { ChangeLine } from '../../../../core/edit/changes.ts'

/** Ce qu'un changement modifie, ligne par ligne. */
defineProps<{ lines: readonly ChangeLine[] }>()
</script>

<template>
  <dl class="space-y-1">
    <div v-for="(line, position) in lines" :key="position" class="break-words">
      <dt class="inline text-muted">{{ line.label }} : </dt>
      <dd class="inline whitespace-pre-line text-default">
        <template v-if="line.before !== undefined && line.after !== undefined"><del class="text-muted">{{ line.before }}</del> <UIcon name="i-lucide-arrow-right" class="mx-0.5 inline-block size-3.5 align-middle text-dimmed" aria-hidden="true" /><span class="sr-only"> devient </span> <ins class="no-underline">{{ line.after }}</ins></template>
        <template v-else-if="line.before !== undefined"><del class="text-muted">{{ line.before }}</del>, supprimé</template>
        <template v-else><ins class="no-underline">{{ line.after }}</ins>, ajouté</template>
      </dd>
    </div>
  </dl>
</template>
