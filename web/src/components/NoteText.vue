<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{ text: string }>()

const LONG = 420
const isLong = computed(() => props.text.length > LONG)
const isOpen = ref(false)
</script>

<template>
  <div class="text-sm">
    <p class="max-w-prose break-words whitespace-pre-line text-default" :class="isLong && !isOpen && 'line-clamp-5'">{{ text }}</p>
    <button v-if="isLong" type="button" class="mt-1 cursor-pointer font-medium text-primary hover:underline" @click="isOpen = !isOpen">
      {{ isOpen ? 'Réduire' : 'Lire la suite' }}
    </button>
  </div>
</template>
