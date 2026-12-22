<script setup lang="ts">
import { APP_NAME } from '../../../core/app.ts'
import PedigreeIllustration from '../PedigreeIllustration.vue'

defineProps<{ title: string }>()
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <header class="border-b border-default">
      <UContainer class="flex h-16 items-center gap-3">
        <img src="/favicon.svg" alt="" class="size-7">
        <span class="font-semibold tracking-tight text-highlighted">{{ APP_NAME }}</span>
      </UContainer>
    </header>
    <UContainer as="main" class="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[5fr_6fr] lg:gap-16">
      <div class="space-y-6">
        <h1 class="text-4xl font-semibold tracking-tight text-balance text-highlighted sm:text-5xl">{{ title }}</h1>
        <slot />
      </div>
      <PedigreeIllustration />
    </UContainer>
  </div>
</template>
