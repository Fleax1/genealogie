<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

/** Raccourcis vers les parties d'une longue page. Ils restent en haut, et suivent la lecture. */
const props = defineProps<{ label: string; tabs: { id: string; label: string; count?: number | undefined }[] }>()
const nav = useTemplateRef('nav')
const current = ref(props.tabs[0]?.id)
/** Partie demandée : elle reste marquée même si la fin de page empêche de l'amener tout en haut. */
let asked: string | undefined
/** L'en-tête de l'appli grandit avec le filtre : les raccourcis se posent juste dessous. */
const top = ref(0)
const header = document.querySelector('header')
const observer = new ResizeObserver(() => (top.value = header?.offsetHeight ?? 0))

function follow() {
  if (asked !== undefined || !nav.value) return
  const line = nav.value.getBoundingClientRect().bottom + 24
  const tops = props.tabs.flatMap(({ id }) => {
    const top = document.getElementById(id)?.getBoundingClientRect().top
    return top === undefined ? [] : [{ id, top }]
  })
  const isAtEnd = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
  current.value = (isAtEnd ? tops.at(-1) : (tops.findLast(({ top }) => top <= line) ?? tops[0]))?.id
}
function show(id: string) {
  asked = current.value = id
  const target = document.getElementById(id)?.getBoundingClientRect().top
  if (target === undefined || !nav.value) return
  const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: window.scrollY + target - top.value - nav.value.offsetHeight - 20, behavior: isStill ? 'auto' : 'smooth' })
}
/** Le doigt ou la molette reprend la main. */
const release = () => (asked = undefined)
onMounted(() => {
  if (header) observer.observe(header)
  window.addEventListener('scroll', follow, { passive: true })
  for (const kind of ['wheel', 'touchmove', 'keydown']) window.addEventListener(kind, release, { passive: true })
})
onBeforeUnmount(() => {
  observer.disconnect()
  window.removeEventListener('scroll', follow)
  for (const kind of ['wheel', 'touchmove', 'keydown']) window.removeEventListener(kind, release)
})
watch(() => props.tabs.map(({ id }) => id).join(), () => nextTick(follow))
</script>

<template>
  <nav ref="nav" :aria-label="label" class="sticky z-5 flex overflow-x-auto overflow-y-hidden border-b border-default bg-(--page-ground)" :style="{ top: `${top}px` }">
    <button
      v-for="{ id, label: name, count } in tabs" :key="id" type="button" :aria-current="current === id ? 'true' : undefined"
      class="-mb-px flex h-11 flex-auto items-center justify-center gap-1 border-b-3 px-2 text-[0.9375rem] whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
      :class="current === id ? 'border-primary font-semibold text-highlighted' : 'border-transparent font-medium text-muted'" @click="show(id)"
    >
      {{ name }}<span v-if="count" class="tabular-nums">{{ count }}</span>
    </button>
  </nav>
</template>
