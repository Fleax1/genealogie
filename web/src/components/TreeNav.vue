<script setup lang="ts">
import { computed } from 'vue'
import { useTreeScreens } from '../tree-screens.ts'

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
const TAB = '-mb-px flex items-center gap-x-1.5 border-b-2 px-2 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary xl:px-2.5'
const colorOf = (isActive: boolean) => (isActive ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-default')
</script>

<template>
  <UContainer class="max-md:hidden">
    <nav aria-label="Écrans de l’arbre" class="-mx-2 flex">
      <RouterLink v-for="tab in tabs" :key="tab.label" :to="tab.to" :class="[TAB, colorOf(tab.isActive)]" :aria-current="tab.isActive ? 'page' : undefined">
        <UIcon :name="tab.icon" class="size-4 max-lg:hidden" />
        {{ tab.label }}
      </RouterLink>
      <UDropdownMenu v-if="items.length > 0" :items="items" :content="{ align: 'end' }" :ui="{ content: 'min-w-60' }">
        <button type="button" :class="[TAB, colorOf(isInside), 'cursor-pointer lg:ml-auto']">
          <UIcon name="i-lucide-search-check" class="size-4 max-lg:hidden" />
          Enquêter
          <UBadge v-if="waiting > 0" size="sm" variant="subtle" class="tabular-nums">{{ waiting }}<span class="sr-only"> à valider</span></UBadge>
          <UIcon name="i-lucide-chevron-down" class="size-4" />
        </button>
        <template #item-trailing="{ item }">
          <UBadge v-if="'count' in item && item.count" size="sm" variant="subtle" class="tabular-nums">{{ item.count }}</UBadge>
        </template>
      </UDropdownMenu>
    </nav>
  </UContainer>
</template>
