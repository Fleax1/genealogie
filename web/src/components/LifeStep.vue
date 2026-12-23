<script setup lang="ts">
/** Une étape d'une vie : l'année à gauche, un point sur le fil, puis ce qui s'est passé. */
defineProps<{ year?: string | undefined; /** Fait d'un proche : le point est creux. */ isRelative?: boolean }>()
defineSlots<{ default(): unknown }>()
</script>

<template>
  <li class="relative flex pb-4 last:pb-0">
    <span class="w-14 shrink-0 pt-px text-sm leading-5.5 font-semibold tabular-nums text-highlighted" aria-hidden="true">{{ year }}</span>
    <span class="absolute top-5 -bottom-1.5 left-[4.1875rem] w-0.5 bg-primary/20 in-[li:last-child]:hidden" aria-hidden="true" />
    <span class="relative mt-1.5 size-3 shrink-0 rounded-full" :class="isRelative ? 'border-2 border-primary bg-default' : 'bg-primary'" aria-hidden="true" />
    <div class="relative ml-3.5 min-w-0 flex-1"><slot /></div>
  </li>
</template>
