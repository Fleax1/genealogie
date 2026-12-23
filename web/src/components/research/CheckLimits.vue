<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { DEFAULT_LIMITS, LIMIT_NAMES, LIMITS, readLimits, type Limits } from '../../../../core/research/checks.ts'
import { messageOf } from '../../data/trees.ts'

/** Seuils au-delà desquels un cas est signalé. Ils valent pour un arbre. */
const props = defineProps<{ limits: Limits; save: (limits: Limits) => Promise<void> }>()
const isOpen = defineModel<boolean>('open', { required: true })
const own = ref<Limits>({ ...props.limits })
const error = ref('')
const isSaving = ref(false)
watch(isOpen, (open) => {
  if (!open) return
  own.value = { ...props.limits }
  error.value = ''
})
const isInitial = computed(() => LIMIT_NAMES.every((name) => own.value[name] === DEFAULT_LIMITS[name]))
const set = (name: keyof Limits, value: number | null | undefined) => (own.value = { ...own.value, [name]: value ?? DEFAULT_LIMITS[name] })

async function send() {
  const limits = readLimits(own.value)
  if (!limits || isSaving.value) return
  isSaving.value = true
  error.value = ''
  try {
    await props.save(limits)
    isOpen.value = false
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="isOpen" title="Seuils" description="Un cas est signalé quand il dépasse ces valeurs. Elles valent pour cet arbre.">
    <template #body>
      <form id="limits-form" class="space-y-3" @submit.prevent="send">
        <div v-for="name in LIMIT_NAMES" :key="name" class="flex items-center justify-between gap-4">
          <label :for="`limit-${name}`" class="min-w-0 text-default">{{ LIMITS[name].label }}</label>
          <span class="flex shrink-0 items-center gap-2">
            <UInputNumber :id="`limit-${name}`" :model-value="own[name]" :min="LIMITS[name].min" :max="LIMITS[name].max" class="w-32" @update:model-value="set(name, $event)" />
            <span class="w-9 text-sm text-muted">{{ LIMITS[name].unit }}</span>
          </span>
        </div>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-end gap-2">
        <UButton class="mr-auto" color="neutral" variant="ghost" icon="i-lucide-rotate-ccw" :disabled="isInitial" @click="own = { ...DEFAULT_LIMITS }">Valeurs de départ</UButton>
        <UButton color="neutral" variant="ghost" @click="isOpen = false">Annuler</UButton>
        <UButton type="submit" form="limits-form" :loading="isSaving">Enregistrer</UButton>
      </div>
    </template>
  </UModal>
</template>
