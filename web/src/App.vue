<script setup lang="ts">
import { fr } from '@nuxt/ui/locale'
import { defineShortcuts } from '@nuxt/ui/composables'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_NAME } from '../../core/app.ts'
import type { TreeSummary } from '../../core/trees.ts'
import FilterBanner from './components/FilterBanner.vue'
import SearchDialog from './components/SearchDialog.vue'
import TreeForm from './components/TreeForm.vue'
import TreeNav from './components/TreeNav.vue'
import TreeSwitcher from './components/TreeSwitcher.vue'
import EmergencyPage from './pages/EmergencyPage.vue'
import LandingPage from './pages/LandingPage.vue'
import PrivacyPage from './pages/PrivacyPage.vue'
import SignInPage from './pages/SignInPage.vue'
import { useSession } from './session.ts'
import { useTrees } from './trees.ts'

const { trees, lastTreeId, refresh, remember } = useTrees()
const { isLoaded, load, mustSignIn, hasAccount, isOwner } = useSession()
const route = useRoute()
const router = useRouter()
const isCreating = ref(false)
const isSearching = ref(false)

defineShortcuts({
  meta_k: { usingInput: true, handler: () => (isSearching.value = true) },
  '/': () => (isSearching.value = true),
})

const routeTreeId = computed(() => Number(route.params.treeId) || 0)
const active = computed(() => trees.value.find(({ id }) => id === (routeTreeId.value || lastTreeId.value)))

watch(routeTreeId, (id) => {
  if (id) remember(id)
}, { immediate: true })
// Une fiche met le nom de la personne à la place.
watch([active, () => route.fullPath], ([tree]) => {
  if (route.name !== 'person' && route.name !== 'link' && route.name !== 'privacy') document.title = tree && routeTreeId.value ? `${tree.name} · ${APP_NAME}` : APP_NAME
})
onMounted(async () => {
  await load()
  if (route.name === 'sign-in' && !mustSignIn.value) await router.replace({ name: 'home' })
  if (!mustSignIn.value) await refresh()
})

// Les propositions gardent leurs boutons en bas de l'écran : un message ne doit pas les couvrir.
const toaster = computed(() => ({ position: 'bottom-center' as const, ...(['proposals', 'checks', 'duplicates'].includes(String(route.name)) && { ui: { viewport: 'bottom-32 sm:bottom-20' } }) }))

const openImport = (tree: TreeSummary) => router.push({ name: 'import', params: { treeId: tree.id } })
</script>

<template>
  <UApp :locale="fr" :toaster="toaster">
    <EmergencyPage v-if="route.name === 'emergency'" />
    <PrivacyPage v-else-if="route.name === 'privacy'" />
    <LandingPage v-else-if="mustSignIn && route.name === 'home'" />
    <SignInPage v-else-if="mustSignIn" />
    <div v-else-if="isLoaded" class="flex flex-col" :class="route.meta.isCanvas ? 'h-dvh overflow-hidden overscroll-none' : 'min-h-dvh'">
      <header class="sticky top-0 z-10 border-b border-default bg-default/90 backdrop-blur">
        <UContainer class="flex h-16 items-center gap-4">
          <RouterLink :to="{ name: 'home' }" class="flex shrink-0 items-center gap-3 rounded-md">
            <img src="/favicon.svg" alt="" class="size-7">
            <span class="font-semibold tracking-tight text-highlighted max-sm:sr-only">{{ APP_NAME }}</span>
          </RouterLink>
          <TreeSwitcher v-if="trees.length > 0" :active="active" @create="isCreating = true" />
          <UButton
            v-if="trees.some((tree) => tree.import)"
            color="neutral"
            variant="outline"
            icon="i-lucide-search"
            class="ml-auto shrink-0"
            aria-label="Rechercher"
            @click="isSearching = true"
          >
            <span class="pr-6 text-muted max-sm:hidden">Rechercher</span>
            <span class="flex gap-0.5 max-sm:hidden" aria-hidden="true"><UKbd value="meta" /><UKbd value="K" /></span>
          </UButton>
          <UButton
            v-if="hasAccount"
            color="neutral"
            variant="ghost"
            icon="i-lucide-circle-user-round"
            class="shrink-0"
            :class="!trees.some((tree) => tree.import) && 'ml-auto'"
            aria-label="Mon compte"
            :to="{ name: 'account' }"
          />
        </UContainer>
        <TreeNav v-if="routeTreeId && active?.import" :tree-id="routeTreeId" />
        <FilterBanner v-if="routeTreeId && active?.import" :tree-id="routeTreeId" />
      </header>
      <RouterView :key="String(route.params.treeId ?? '')" @create="isCreating = true" />
    </div>
    <template v-if="isLoaded && !mustSignIn && route.name !== 'privacy'">
      <TreeForm v-if="isOwner" v-model:open="isCreating" @saved="openImport" />
      <SearchDialog v-model:open="isSearching" :active="active" />
    </template>
  </UApp>
</template>
