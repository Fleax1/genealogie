<script setup lang="ts">
// Dessin décoratif d'une ascendance sur quatre générations, numérotée en Sosa.
const GENERATIONS = 4
const HEIGHT = 440
const COLUMN = 142
const BOX = { width: 104, height: 40 }

const boxes = Array.from({ length: 2 ** GENERATIONS - 1 }, (_, index) => {
  const sosa = index + 1
  const generation = Math.floor(Math.log2(sosa))
  const count = 2 ** generation
  return {
    sosa,
    generation,
    x: generation * COLUMN + 1,
    y: ((sosa - count + 0.5) * HEIGHT) / count,
  }
})

const links = boxes.slice(1).map((parent) => {
  const child = boxes[Math.floor(parent.sosa / 2) - 1]!
  const start = child.x + BOX.width
  const middle = (start + parent.x) / 2
  return {
    sosa: parent.sosa,
    generation: parent.generation,
    path: `M${start} ${child.y}C${middle} ${child.y} ${middle} ${parent.y} ${parent.x} ${parent.y}`,
  }
})
</script>

<template>
  <svg :viewBox="`0 0 ${3 * COLUMN + BOX.width + 2} ${HEIGHT}`" aria-hidden="true" class="w-full">
    <g fill="none" stroke-width="1.5" class="stroke-primary/40">
      <path
        v-for="link in links"
        :key="link.sosa"
        :d="link.path"
        class="appear"
        :style="{ animationDelay: `${link.generation * 120}ms` }"
      />
    </g>
    <g
      v-for="box in boxes"
      :key="box.sosa"
      class="appear"
      :style="{ animationDelay: `${box.generation * 120 + 60}ms` }"
    >
      <rect
        :x="box.x"
        :y="box.y - BOX.height / 2"
        :width="BOX.width"
        :height="BOX.height"
        rx="10"
        :class="box.sosa === 1 ? 'fill-primary' : 'fill-(--ui-bg) stroke-(--ui-border-accented)'"
      />
      <text
        :x="box.x + 14"
        :y="box.y + 4.5"
        class="text-[13px] font-semibold tabular-nums"
        :class="box.sosa === 1 ? 'fill-(--ui-bg)' : 'fill-primary'"
      >
        {{ box.sosa }}
      </text>
      <g :class="box.sosa === 1 ? 'fill-(--ui-bg)/70' : 'fill-(--ui-border-accented)'">
        <rect :x="box.x + 40" :y="box.y - 8" :width="box.sosa % 2 ? 48 : 40" height="5" rx="2.5" />
        <rect :x="box.x + 40" :y="box.y + 3" width="26" height="5" rx="2.5" opacity="0.6" />
      </g>
    </g>
  </svg>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .appear {
    animation: appear 500ms ease-out backwards;
  }
}

@keyframes appear {
  from {
    opacity: 0;
    transform: translateX(-8px);
  }
}
</style>
