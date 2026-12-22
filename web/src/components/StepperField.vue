<script setup lang="ts">
const model = defineModel<number>({ required: true })
defineProps<{ label: string; max: number }>()
</script>

<template>
  <div class="flex items-center justify-between gap-4 text-sm" role="group" :aria-label="label">
    <span class="text-default">{{ label }}</span>
    <span class="flex items-center gap-1">
      <UButton color="neutral" variant="outline" icon="i-lucide-minus" aria-label="Une génération de moins" :disabled="model <= 0" @click="model--" />
      <output class="w-7 text-center font-semibold text-highlighted tabular-nums">{{ model }}</output>
      <UButton color="neutral" variant="outline" icon="i-lucide-plus" aria-label="Une génération de plus" :disabled="model >= max" @click="model++" />
    </span>
  </div>
</template>
