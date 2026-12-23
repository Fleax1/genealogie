<script setup lang="ts">
/** Deux années, bornes comprises. Vide : pas de limite. */
defineProps<{ label: string; help?: string; size?: 'md' | 'lg' }>()
const from = defineModel<number | null>('from', { required: true })
const to = defineModel<number | null>('to', { required: true })
const read = (value: unknown) => (/^\d{1,4}$/.test(String(value).trim()) ? Number(value) : null)
</script>

<template>
  <UFormField :label="label" :help="help">
    <div class="flex items-center gap-2">
      <UInput :model-value="from ?? ''" :size="size ?? 'lg'" class="w-24" inputmode="numeric" maxlength="4" placeholder="1801" autocomplete="off" :aria-label="`${label} : de`" @update:model-value="from = read($event)" />
      <span class="text-sm text-muted">à</span>
      <UInput :model-value="to ?? ''" :size="size ?? 'lg'" class="w-24" inputmode="numeric" maxlength="4" placeholder="1810" autocomplete="off" :aria-label="`${label} : à`" @update:model-value="to = read($event)" />
    </div>
  </UFormField>
</template>
