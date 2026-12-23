<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ActionGroup, MenuAction } from '../../ui/actions.ts'
import { isPhone } from '../../ui/screen.ts'

/** Des actions rangées par intention, derrière un seul bouton. Panneau du bas sur téléphone, menu sur ordinateur. */
const props = defineProps<{ title: string; groups: ActionGroup[] }>()
defineSlots<{ default(): unknown }>()
const isOpen = ref(false)
const shown = computed(() => props.groups.filter(({ actions }) => actions.length > 0))
const items = computed(() => shown.value.map((group) => [
  { type: 'label' as const, label: group.title },
  ...group.actions.map((action) => ({ label: action.label, icon: action.icon, ...(action.to && { to: action.to }), ...(action.isDanger && { color: 'error' as const }), ...(action.onSelect && { onSelect: () => choose(action) }) })),
]))

/** L'action attend que le panneau ou le menu soit fermé : sinon, en se fermant, il peut emporter la fenêtre qu'elle ouvre. */
let chosen: MenuAction | undefined
function choose(action: MenuAction) {
  if (action.isImmediate) action.onSelect?.()
  else chosen = action
  isOpen.value = false
}
function onClosed() {
  const action = chosen
  chosen = undefined
  action?.onSelect?.()
}
const ROW = 'flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left font-medium focus-visible:outline-2 focus-visible:outline-primary active:bg-elevated'
</script>

<template>
  <UDrawer v-if="isPhone" v-model:open="isOpen" :title="title" description="Choisis une action" :ui="{ header: 'sr-only', container: 'pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]' }" @animation-end="!$event && onClosed()">
    <slot />
    <template #body>
      <p class="px-3 text-lg font-semibold text-highlighted" aria-hidden="true">{{ title }}</p>
      <section v-for="group in shown" :key="group.title" :aria-label="group.title" class="mt-4">
        <h3 class="px-3 pb-1 text-sm text-muted">{{ group.title }}</h3>
        <ul>
          <li v-for="action in group.actions" :key="action.label">
            <RouterLink v-if="action.to" :to="action.to" :class="[ROW, 'text-highlighted']" @click="isOpen = false">
              <UIcon :name="action.icon" class="size-5 shrink-0 text-muted" />{{ action.label }}
            </RouterLink>
            <button v-else type="button" :class="[ROW, action.isDanger ? 'text-error' : 'text-highlighted']" @click="choose(action)">
              <UIcon :name="action.icon" class="size-5 shrink-0" :class="!action.isDanger && 'text-muted'" />{{ action.label }}
            </button>
          </li>
        </ul>
      </section>
    </template>
  </UDrawer>
  <UDropdownMenu v-else :items="items" :content="{ align: 'end', onCloseAutoFocus: onClosed }" :ui="{ content: 'min-w-64' }"><slot /></UDropdownMenu>
</template>
