<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useTreeScreens } from '../../ui/tree-screens.ts'

/** Écrans d'un arbre, sur téléphone : quatre sous le pouce, les autres rangés dans « Menu ». */
const props = defineProps<{ treeId: number }>()
const route = useRoute()
const { main, more, groups, waiting } = useTreeScreens(() => props.treeId)
const isOpen = ref(false)
watch(() => route.fullPath, () => (isOpen.value = false))

const sections = computed(() => [{ label: 'Explorer', screens: more.value }, ...groups.value])
const isInside = computed(() => sections.value.some(({ screens }) => screens.some(({ isActive }) => isActive)))
const TAB = 'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-medium max-[22rem]:text-[0.625rem] max-[22rem]:tracking-tight focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'
const colorOf = (isActive: boolean) => (isActive ? 'text-primary' : 'text-muted')
</script>

<template>
  <div class="sticky bottom-0 z-10 shrink-0 border-t border-default bg-default/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
    <nav aria-label="Écrans de l’arbre" class="flex h-14 px-1">
      <RouterLink v-for="tab in main" :key="tab.label" :to="tab.to" :class="[TAB, colorOf(tab.isActive)]" :aria-current="tab.isActive ? 'page' : undefined">
        <UIcon :name="tab.icon" class="size-5.5" />
        {{ tab.label }}
      </RouterLink>
      <button type="button" :class="[TAB, colorOf(isInside)]" aria-haspopup="dialog" :aria-expanded="isOpen" @click="isOpen = true">
        <UIcon name="i-lucide-menu" class="size-5.5" />
        Menu
        <template v-if="waiting > 0">
          <span class="absolute top-1.5 left-1/2 ml-2 size-2.5 rounded-full bg-primary ring-2 ring-(--ui-bg)" aria-hidden="true" />
          <span class="sr-only">, propositions à valider</span>
        </template>
      </button>
    </nav>
    <UDrawer v-model:open="isOpen" title="Menu" description="Les autres écrans de l’arbre" :ui="{ header: 'sr-only', container: 'pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]' }">
      <template #body>
        <nav aria-label="Autres écrans" class="space-y-5">
          <section v-for="{ label, screens } in sections" :key="label" :aria-label="label">
            <h3 class="mb-1.5 text-sm text-muted">{{ label }}</h3>
            <ul class="grid grid-cols-2 gap-2">
              <li v-for="one in screens" :key="one.label">
                <RouterLink
                  :to="one.to" class="flex h-12 items-center gap-2.5 rounded-lg px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
                  :class="one.isActive ? 'bg-primary/10 text-primary' : 'bg-elevated/60 text-default active:bg-elevated'" :aria-current="one.isActive ? 'page' : undefined" @click="isOpen = false"
                >
                  <UIcon :name="one.icon" class="size-5 shrink-0" :class="!one.isActive && 'text-muted'" />
                  <span class="min-w-0 leading-tight">{{ one.label }}</span>
                  <UBadge v-if="one.count" size="sm" class="ml-auto tabular-nums">{{ one.count }}</UBadge>
                </RouterLink>
              </li>
            </ul>
          </section>
        </nav>
      </template>
    </UDrawer>
  </div>
</template>
