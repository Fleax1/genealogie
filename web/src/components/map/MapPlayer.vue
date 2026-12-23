<script setup lang="ts">
import { computed } from 'vue'
import { formatKm } from '../../ui/map.ts'
import { SPEEDS, type useJourney } from '../../ui/journey.ts'
import { plural } from '../../data/trees.ts'

/** Lecture des déplacements : une génération après l'autre, jusqu'à la racine. */
const props = defineProps<{ player: ReturnType<typeof useJourney> }>()
defineEmits<{ list: [] }>()
const { isPlaying, speed, step, last, generation, isWhole, toggle, summary } = props.player
const speedLabel = (value: number) => `${new Intl.NumberFormat('fr-FR').format(value)}×`
const wholeText = computed(() => {
  const { people, median } = summary.value.all
  return `${plural(people, 'déplacement connu', 'déplacements connus')}${median === undefined ? '' : `, distance médiane ${formatKm(median)}`}.`
})
const stepText = computed(() => {
  const { homes, arrivals: { median } } = summary.value
  return `${plural(homes, 'ancêtre situé', 'ancêtres situés')}${median === undefined ? '' : `, distance médiane ${formatKm(median)} depuis la génération d’avant`}.`
})
</script>

<template>
  <section class="tree-float w-full p-3 sm:max-w-xl" aria-label="Lecture des déplacements">
    <div class="flex items-center gap-2">
      <UButton
        size="lg" :icon="isPlaying ? 'i-lucide-pause' : 'i-lucide-play'" :aria-label="isPlaying ? 'Mettre en pause' : 'Lire les déplacements'"
        :disabled="last === 0" @click="toggle()"
      />
      <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-chevron-left" aria-label="Génération plus ancienne" :disabled="step === 0" @click="step--" />
      <USlider v-model="step" class="min-w-0 flex-1" :min="0" :max="Math.max(1, last)" :disabled="last === 0" aria-label="Avancement" :aria-valuetext="`Génération ${generation}`" />
      <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-chevron-right" aria-label="Génération suivante" :disabled="step === last" @click="step++" />
      <USelect v-model="speed" :items="SPEEDS.map((value) => ({ value, label: speedLabel(value) }))" class="w-18" aria-label="Vitesse" />
    </div>
    <p class="mt-2 text-sm text-muted" :aria-live="isPlaying ? 'off' : 'polite'" data-testid="map-summary">
      <template v-if="isWhole">
        <strong class="font-semibold text-default">Toutes les générations</strong> : {{ wholeText }}
      </template>
      <template v-else>
        <strong class="font-semibold text-default">Génération {{ generation }}</strong><template v-if="summary.year !== undefined">, vers {{ summary.year }}</template> :
        {{ stepText }}
      </template>
      <button type="button" class="ml-1 cursor-pointer font-medium text-primary underline underline-offset-4" @click="$emit('list')">Voir la liste</button>
    </p>
  </section>
</template>
