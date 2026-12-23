<script setup lang="ts">
import { computed } from 'vue'
import { useTreeScreens } from '../../ui/tree-screens.ts'

/** Écrans d'un arbre, sur ordinateur et tablette. Sur téléphone, TreeBar les montre en bas. */
const props = defineProps<{ treeId: number }>()
const { main, more, groups, waiting } = useTreeScreens(() => props.treeId)

/** L'ordre de lecture d'un arbre : ses dessins d'abord, puis ses listes. */
const tabs = computed(() => {
  const [home, family, ascent, people] = main.value
  const [descent, ...others] = more.value
  return [home!, family!, ascent!, descent!, people!, ...others]
})
const items = computed(() => groups.value.map(({ label, screens }) => [
  { type: 'label' as const, label },
  ...screens.map((one) => ({ label: one.label, icon: one.icon, to: one.to, active: one.isActive, 'aria-current': one.isActive ? 'page' as const : undefined, count: one.count })),
]))
const isInside = computed(() => groups.value.some(({ screens }) => screens.some(({ isActive }) => isActive)))
const TAB = 'flex min-h-10 items-center gap-x-1.5 rounded-lg px-3 max-lg:px-2 text-[0.9375rem] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary xl:max-2xl:px-2.5'
const colorOf = (isActive: boolean) => (isActive ? 'bg-primary/10 font-semibold text-primary' : 'font-medium text-muted hover:bg-elevated hover:text-default')
</script>

<template>
  <nav aria-label="Écrans de l’arbre" class="flex gap-0.5 max-xl:-mx-3 max-lg:-mx-2 max-xl:pb-2 max-md:hidden">
    <RouterLink v-for="tab in tabs" :key="tab.label" :to="tab.to" :class="[TAB, colorOf(tab.isActive)]" :aria-current="tab.isActive ? 'page' : undefined">{{ tab.label }}</RouterLink>
    <UDropdownMenu v-if="items.length > 0" :items="items" :content="{ align: 'end' }" :ui="{ content: 'min-w-60' }">
      <button type="button" :class="[TAB, colorOf(isInside), 'cursor-pointer max-xl:ml-auto']">
        Enquêter
        <UBadge v-if="waiting > 0" size="sm" variant="subtle" class="tabular-nums">{{ waiting }}<span class="sr-only"> à valider</span></UBadge>
        <UIcon name="i-lucide-chevron-down" class="size-4" />
      </button>
      <template #item-trailing="{ item }">
        <UBadge v-if="'count' in item && item.count" size="sm" variant="subtle" class="tabular-nums">{{ item.count }}</UBadge>
      </template>
    </UDropdownMenu>
  </nav>
</template>
