<script setup lang="ts">
import { computed, useId } from 'vue'
import { searchKey } from '../../../../core/text/text.ts'

const { places, label = 'Lieu', isBrief } = defineProps<{ places: readonly string[]; label?: string; isBrief?: boolean }>()
const place = defineModel<string>({ required: true })

const MAX_SUGGESTIONS = 8
const listId = useId()
/** Lieux déjà écrits dans l'arbre, pour garder la même orthographe. */
const suggestions = computed(() => {
  const key = searchKey(place.value)
  if (key.length < 2) return []
  const found: string[] = []
  for (const one of places) {
    if (one !== place.value && searchKey(one).includes(key)) found.push(one)
    if (found.length === MAX_SUGGESTIONS) break
  }
  return found
})
</script>

<template>
  <UFormField :label="label" :help="isBrief ? undefined : 'De la commune au pays, séparés par des virgules.'">
    <UInput v-model="place" size="lg" class="w-full" autocomplete="off" :list="listId" />
    <datalist :id="listId"><option v-for="one in suggestions" :key="one" :value="one" /></datalist>
  </UFormField>
</template>
