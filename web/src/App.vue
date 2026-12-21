<script setup lang="ts">
import { fr } from '@nuxt/ui/locale'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_NAME } from '../../core/app.ts'
import type { TreeSummary } from '../../core/trees.ts'
import TreeForm from './components/TreeForm.vue'
import TreeSwitcher from './components/TreeSwitcher.vue'
import { useTrees } from './trees.ts'

const { trees, lastTreeId, refresh, remember } = useTrees()
const route = useRoute()
const router = useRouter()
const isCreating = ref(false)

const routeTreeId = computed(() => Number(route.params.treeId) || 0)
const active = computed(() => trees.value.find(({ id }) => id === (routeTreeId.value || lastTreeId.value)))

watch(routeTreeId, (id) => {
  if (id) remember(id)
}, { immediate: true })
watch(active, (tree) => {
  document.title = tree && routeTreeId.value ? `${tree.name} · ${APP_NAME}` : APP_NAME
})
onMounted(refresh)

const openImport = (tree: TreeSummary) => router.push({ name: 'import', params: { treeId: tree.id } })
</script>

<template>
  <UApp :locale="fr">
    <div class="flex min-h-dvh flex-col">
      <header class="sticky top-0 z-10 border-b border-default bg-default/90 backdrop-blur">
        <UContainer class="flex h-16 items-center gap-4">
          <RouterLink :to="{ name: 'home' }" class="flex shrink-0 items-center gap-3 rounded-md">
            <img src="/favicon.svg" alt="" class="size-7">
            <span class="font-semibold tracking-tight text-highlighted max-sm:sr-only">{{ APP_NAME }}</span>
          </RouterLink>
          <TreeSwitcher v-if="trees.length > 0" :active="active" @create="isCreating = true" />
        </UContainer>
      </header>
      <RouterView :key="String(route.params.treeId ?? '')" @create="isCreating = true" />
    </div>
    <TreeForm v-model:open="isCreating" @saved="openImport" />
  </UApp>
</template>
