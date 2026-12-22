<script setup lang="ts">
/** Cadre d'une statistique, avec un choix entre le graphique et le tableau. */
defineProps<{ title: string; help?: string; hasTable?: boolean }>()
const isTable = defineModel<boolean>('isTable', { default: false })
</script>

<template>
  <section class="min-w-0 rounded-xl bg-default p-4 ring ring-default sm:p-5" :aria-label="title">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="font-semibold text-highlighted">{{ title }}</h2>
        <p v-if="help" class="mt-0.5 text-sm text-muted">{{ help }}</p>
      </div>
      <UButton
        v-if="hasTable" class="shrink-0" size="sm" color="neutral" variant="outline" :icon="isTable ? 'i-lucide-chart-column' : 'i-lucide-table-2'"
        :aria-label="isTable ? 'Voir le graphique' : 'Voir le tableau'" :title="isTable ? 'Voir le graphique' : 'Voir le tableau'" @click="isTable = !isTable"
      />
      <slot name="actions" />
    </div>
    <div class="mt-4"><slot /></div>
  </section>
</template>
