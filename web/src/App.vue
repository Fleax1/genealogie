<script setup lang="ts">
import { fr } from '@nuxt/ui/locale'
import { defineShortcuts } from '@nuxt/ui/composables'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_NAME } from '../../core/app.ts'
import type { TreeSummary } from '../../core/trees.ts'
import FilterBanner from './components/FilterBanner.vue'
import FilterButton from './components/FilterButton.vue'
import SearchDialog from './components/SearchDialog.vue'
import TreeBar from './components/TreeBar.vue'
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

/** Arbre dont les écrans sont proposés. « Chercher en ligne » réunit tous les arbres, mais garde le menu de celui d'où l'on vient. */
const menuTreeId = computed(() => {
  const id = routeTreeId.value || (route.name === 'roadmap' ? Number(route.query.depuis) || 0 : 0)
  return trees.value.some((tree) => tree.id === id && tree.import) ? id : 0
})
// Un écran fait pour une seule tâche, trancher ou saisir, garde le bas du téléphone pour elle.
const hasBar = computed(() => menuTreeId.value > 0 && !route.meta.isTask)
// Un message ne doit couvrir ni ces boutons, ni le menu du téléphone.
const toaster = computed(() => ({ position: 'bottom-center' as const, ...(route.meta.isTask ? { ui: { viewport: 'bottom-[calc(8rem+env(safe-area-inset-bottom))] sm:bottom-[calc(5rem+env(safe-area-inset-bottom))]' } } : hasBar.value && { ui: { viewport: 'max-md:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]' } }) }))

const openImport = (tree: TreeSummary) => router.push({ name: 'import', params: { treeId: tree.id } })
</script>

<template>
  <UApp :locale="fr" :toaster="toaster">
    <EmergencyPage v-if="route.name === 'emergency'" />
    <PrivacyPage v-else-if="route.name === 'privacy'" />
    <LandingPage v-else-if="mustSignIn && route.name === 'home'" />
    <SignInPage v-else-if="mustSignIn" />
    <div v-else-if="isLoaded" class="flex flex-col" :class="[route.meta.isCanvas ? 'h-dvh overflow-hidden overscroll-none' : 'min-h-dvh', hasBar ? 'md:pb-[env(safe-area-inset-bottom)]' : 'pb-[env(safe-area-inset-bottom)]']">
      <header class="sticky top-0 z-10 border-b border-default bg-default/90 backdrop-blur">
        <!-- Une seule rangée sur grand écran. Entre les deux, les onglets passent dessous. -->
        <div class="mx-auto flex max-w-(--ui-container) flex-wrap items-center gap-x-4 px-4 max-md:h-14 max-md:flex-nowrap max-md:gap-x-2 sm:px-6 lg:px-8 xl:h-16 xl:max-w-[100rem] xl:flex-nowrap">
          <div class="flex min-w-0 items-center gap-4 max-md:contents md:h-14">
            <RouterLink :to="{ name: 'home' }" class="flex shrink-0 items-center gap-3 rounded-md">
              <img src="/favicon.svg" alt="" class="size-7">
              <span class="font-semibold tracking-tight text-highlighted" :class="menuTreeId ? 'sr-only' : 'max-sm:sr-only'">{{ APP_NAME }}</span>
            </RouterLink>
            <TreeSwitcher v-if="trees.length > 0" :active="active" @create="isCreating = true" />
          </div>
          <TreeNav v-if="menuTreeId" class="max-xl:order-last max-xl:w-full xl:mx-auto" :tree-id="menuTreeId" />
          <div class="ml-auto flex shrink-0 items-center gap-1.5" :class="menuTreeId > 0 && 'xl:ml-0'">
            <FilterButton v-if="routeTreeId && active?.import" :tree-id="routeTreeId" />
            <UButton
              v-if="trees.some((tree) => tree.import)"
              color="neutral"
              variant="ghost"
              size="xl"
              icon="i-lucide-search"
              class="shrink-0"
              aria-label="Rechercher"
              title="Rechercher (⌘K ou Ctrl K)"
              @click="isSearching = true"
            />
            <UButton
              v-if="hasAccount"
              color="neutral"
              variant="ghost"
              size="xl"
              icon="i-lucide-circle-user-round"
              class="shrink-0"
              aria-label="Mon compte"
              :to="{ name: 'account' }"
            />
          </div>
        </div>
        <FilterBanner v-if="routeTreeId && active?.import" :tree-id="routeTreeId" />
      </header>
      <RouterView :key="String(route.params.treeId ?? '')" @create="isCreating = true" />
      <TreeBar v-if="hasBar" :tree-id="menuTreeId" />
    </div>
    <template v-if="isLoaded && !mustSignIn && route.name !== 'privacy'">
      <TreeForm v-if="isOwner" v-model:open="isCreating" @saved="openImport" />
      <SearchDialog v-model:open="isSearching" :active="active" />
    </template>
  </UApp>
</template>
