<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, ref, watch } from 'vue'
import { countryLabel, countryNeeded, findTowns, isVaguePlace, type Position } from '../../../core/gazetteer.ts'
import { api } from '../api.ts'
import { readCountry, usePlaces } from '../places.ts'
import { replacePosition, type LoadedTree } from '../tree-data.ts'
import { messageOf } from '../trees.ts'

/** Placer un lieu à la main : chercher une commune, ou toucher la carte. Le texte du fichier ne change pas. */
const props = defineProps<{ tree: LoadedTree; place: number }>()
const draft = defineModel<Position | undefined>('draft', { required: true })
const emit = defineEmits<{ close: []; show: [at: Position] }>()
const toast = useToast()

const text = computed(() => props.tree.places[props.place] ?? '')
const mark = computed(() => props.tree.positions[props.place])
const isManual = computed(() => mark.value?.source === 'manual')
const { gazetteer } = usePlaces(() => props.tree)
/** Choix fait ici. Sinon le dernier enregistré, puis ce que dit le texte : « Afrique » reste vague où que soit le point. */
const chosen = ref<boolean>()
const isRough = computed({
  get: () => chosen.value ?? mark.value?.isApproximate ?? (gazetteer.value !== undefined && isVaguePlace(text.value, gazetteer.value)),
  set: (value) => (chosen.value = value),
})
const search = ref('')
const country = ref('FR')
/** Une nouvelle liste est prête : la recherche recommence. */
const ready = ref(0)
const isSaving = ref(false)
watch(() => props.place, () => {
  search.value = ''
  chosen.value = undefined
  country.value = countryNeeded(text.value)
}, { immediate: true })
watch(country, async (code) => {
  try {
    await readCountry(code)
    ready.value++
  } catch (error) {
    toast.add({ title: messageOf(error), color: 'error', icon: 'i-lucide-triangle-alert' })
  }
}, { immediate: true })

const countries = computed(() => Object.keys(gazetteer.value?.world.countries ?? {}).map((value) => ({ value, label: countryLabel(value) })).sort((a, b) => a.label.localeCompare(b.label, 'fr')))
const found = computed(() => {
  const index = ready.value >= 0 ? gazetteer.value?.countries.get(country.value) : undefined
  return index ? findTowns(index, search.value) : []
})
const isSame = (at: Position) => draft.value?.[0] === at[0] && draft.value[1] === at[1]
function pick(at: Position) {
  draft.value = at
  emit('show', at)
}

async function save(position: Position | null) {
  isSaving.value = true
  const isApproximate = isRough.value
  try {
    await api.placeOnMap(props.tree.treeId, text.value, position, position ? isApproximate : undefined)
    replacePosition(props.tree.treeId, props.place, position ? { at: position, source: 'manual', isApproximate } : undefined)
    toast.add({ title: position ? 'Lieu placé' : 'Position automatique rétablie', icon: 'i-lucide-map-pin' })
    emit('close')
  } catch (error) {
    toast.add({ title: messageOf(error), color: 'error', icon: 'i-lucide-triangle-alert' })
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <aside class="tree-float absolute inset-x-3 bottom-3 z-[1] max-h-[60%] overflow-y-auto p-4 sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:max-h-[calc(100%-2rem)] sm:w-88" aria-label="Placer un lieu">
    <h2 class="pr-9 text-lg leading-tight font-semibold break-words text-highlighted">Placer « {{ text }} »</h2>
    <p class="mt-1 text-sm text-muted">Cherche une commune, ou touche la carte. Le texte de l’arbre ne change pas.</p>
    <div class="mt-3 flex gap-2">
      <UInput v-model="search" icon="i-lucide-search" class="min-w-0 flex-1" placeholder="Commune" aria-label="Chercher une commune" autocomplete="off" />
      <USelectMenu v-model="country" :items="countries" value-key="value" class="w-32" aria-label="Pays" :search-input="{ placeholder: 'Pays' }" />
    </div>
    <ul v-if="found.length > 0" class="mt-2 max-h-52 divide-y divide-default overflow-y-auto rounded-lg bg-default ring ring-default" aria-label="Communes trouvées">
      <li v-for="{ name, at } in found" :key="`${name}.${at}`">
        <button type="button" class="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-elevated focus-visible:bg-elevated focus-visible:outline-none" :aria-pressed="isSame(at)" @click="pick(at)">
          <span class="min-w-0 break-words text-default">{{ name }}</span><UIcon v-if="isSame(at)" name="i-lucide-check" class="size-4 shrink-0 text-primary" />
        </button>
      </li>
    </ul>
    <p v-else-if="search.trim().length > 1" class="mt-2 text-sm text-muted">Aucune commune de ce nom. Touche la carte à l’endroit voulu.</p>
    <USwitch v-model="isRough" class="mt-4" label="Position approximative" description="Le point est signalé comme tel et ne compte pas dans les distances." />
    <div class="mt-4 flex flex-wrap gap-2">
      <UButton size="lg" icon="i-lucide-check" :disabled="!draft" :loading="isSaving" @click="save(draft!)">Enregistrer</UButton>
      <UButton v-if="isManual" size="lg" color="neutral" variant="subtle" icon="i-lucide-rotate-ccw" :disabled="isSaving" @click="save(null)">Position automatique</UButton>
      <UButton size="lg" color="neutral" variant="ghost" @click="emit('close')">Annuler</UButton>
    </div>
  </aside>
</template>
