<script setup lang="ts">
/** Un nombre et ce qu'il compte. Se touche s'il ouvre une liste. */
defineProps<{ label: string; value: string; detail?: string; isLink?: boolean }>()
defineEmits<{ open: [] }>()
</script>

<template>
  <component
    :is="isLink ? 'button' : 'div'" :type="isLink ? 'button' : undefined"
    class="flex flex-col rounded-xl bg-default p-4 text-left ring ring-default" :class="isLink && 'cursor-pointer hover:ring-primary focus-visible:outline-2 focus-visible:outline-primary'"
    @click="isLink && $emit('open')"
  >
    <span class="text-sm text-muted">{{ label }}</span>
    <span class="mt-1 text-2xl font-semibold tracking-tight text-highlighted">{{ value }}</span>
    <span v-if="detail" class="text-sm text-muted">{{ detail }}</span>
  </component>
</template>
