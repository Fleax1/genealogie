<script setup lang="ts">
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/tree/ancestors.ts'
import type { MergePreview, MergeRow, MergeSide } from '../../../core/merge/merge-people.ts'
import { displayName } from '../../../core/text/names.ts'
import { canModify } from '../../../core/sharing/sharing.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { api, ApiError } from '../api.ts'
import ComparedPerson from '../components/merge/ComparedPerson.vue'
import MissingTree from '../components/research/MissingTree.vue'
import { useEditing } from '../data/editing.ts'
import { useTreeData } from '../data/tree-data.ts'
import { messageOf, plural, summaryOf } from '../data/trees.ts'

/** Réunir deux fiches : choisir là où elles se contredisent, voir ce qui est gardé, puis confirmer. */
const route = useRoute()
const router = useRouter()
const [treeId, keptId, otherId] = [Number(route.params.treeId), Number(route.params.keptId), Number(route.params.otherId)]
const summary = computed(() => summaryOf(treeId))
const isAllowed = computed(() => summary.value !== undefined && canModify(summary.value.access))
const { tree } = useTreeData(() => treeId)
const { ancestors } = useAncestorFilter(() => treeId)
const { merge } = useEditing(() => treeId)

const people = computed(() => [keptId, otherId].flatMap((id) => tree.value?.personOf.get(id) ?? []))
const preview = shallowRef<MergePreview>()
const choices = reactive<Record<string, MergeSide>>({})
const problem = ref('')
const isSaving = ref(false)
async function read() {
  problem.value = ''
  try {
    const next = await api.readMerge(treeId, keptId, otherId)
    // Un choix déjà fait reste, sauf si l'information a changé entre-temps.
    const known = new Map(preview.value?.rows.map((row) => [row.key, JSON.stringify(row)]))
    for (const row of next.rows) {
      if (known.get(row.key) === JSON.stringify(row)) continue
      if (row.options && row.initial) choices[row.key] = row.initial
      else delete choices[row.key]
    }
    preview.value = next
  } catch (cause) {
    preview.value = undefined
    problem.value = messageOf(cause)
  }
}
// L'arbre peut changer ailleurs : les deux fiches sont relues.
watch([isAllowed, () => summary.value?.version], ([allowed]) => {
  if (allowed && !isSaving.value) void read()
}, { immediate: true })

const asked = computed(() => preview.value?.rows.filter(({ options }) => options) ?? [])
/** Les vraies contradictions d'abord : celles où rien n'est proposé. */
const sorted = computed(() => [...asked.value.filter(({ initial }) => !initial), ...asked.value.filter(({ initial }) => initial)])
const plain = computed(() => preview.value?.rows.filter(({ options }) => !options) ?? [])
const left = computed(() => asked.value.filter(({ key }) => !choices[key]).length)
const sidesOf = (row: MergeRow) => (row.options ?? []).map((side) => ({ side, lines: side === 'both' ? ['Garder les deux'] : row[side].length > 0 ? row[side] : ['Rien'] }))
const valuesOf = ({ kept, other }: MergeRow) => [...new Set([...kept, ...other])]

async function confirm() {
  if (!preview.value || left.value > 0 || isSaving.value) return
  isSaving.value = true
  problem.value = ''
  const asksFor = new Set(asked.value.map(({ key }) => key))
  try {
    await merge(preview.value.version, { keptId, otherId, choices: Object.fromEntries(Object.entries(choices).filter(([key]) => asksFor.has(key))) }, 'Fiches fusionnées')
    // Vers le doublon suivant, ou vers la fiche réunie. L'écran de fusion quitte l'historique : il n'a plus rien à comparer.
    const back: unknown = window.history.state?.back
    const from = typeof back === 'string' ? router.resolve(back) : undefined
    if (from?.name === 'duplicates' && Number(from.params.treeId) === treeId) router.back()
    else await router.replace({ name: 'person', params: { treeId, personId: keptId } })
  } catch (cause) {
    const message = messageOf(cause)
    if (cause instanceof ApiError && cause.status === 409) await read()
    problem.value = message
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="flex min-h-0 flex-1 flex-col gap-4 pt-3">
    <div class="flex shrink-0 items-center gap-3">
      <UButton color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour sans fusionner" @click="router.back()" />
      <h1 class="font-semibold text-highlighted">Fusionner deux fiches</h1>
    </div>
    <UAlert v-if="problem" class="shrink-0" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" />
    <p v-if="!isAllowed" class="text-default">Seules les personnes qui peuvent modifier les fiches peuvent les fusionner.</p>
    <template v-else-if="tree && preview && people.length === 2">
      <div class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-1">
        <div class="max-w-4xl space-y-6 pb-4">
          <div class="grid gap-3 sm:grid-cols-2 sm:gap-4" :class="sorted.length > 0 && 'max-sm:hidden'">
            <ComparedPerson v-for="person in people" :key="person.id" :tree="tree" :person="person" :sosa="formatSosa(ancestors?.numbers.get(person.id))" />
          </div>
          <section v-if="sorted.length > 0" aria-labelledby="choices-title" class="space-y-4">
            <div>
              <h2 id="choices-title" class="text-lg font-semibold text-highlighted">Que garder ?</h2>
              <p class="text-sm text-muted">Les deux fiches ne disent pas la même chose. Leurs sources et leurs notes restent, quel que soit ton choix.</p>
            </div>
            <fieldset v-for="row in sorted" :key="row.key" class="min-w-0">
              <legend class="mb-1.5 text-sm font-medium text-highlighted">{{ row.label }}</legend>
              <div class="grid gap-2" :class="row.options!.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'">
                <label v-for="{ side, lines } in sidesOf(row)" :key="side" class="flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg bg-default px-3 py-2.5 ring ring-default hover:bg-elevated/50 has-checked:bg-primary/5 has-checked:ring-2 has-checked:ring-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary">
                  <input v-model="choices[row.key]" type="radio" :name="row.key" :value="side" class="mt-1 size-4 shrink-0 accent-(--ui-primary) outline-none">
                  <span class="min-w-0 text-default"><span v-for="line in lines" :key="line" class="block break-words">{{ line }}</span></span>
                </label>
              </div>
            </fieldset>
          </section>
          <section v-if="plain.length > 0" aria-labelledby="kept-title">
            <h2 id="kept-title" class="mb-2 text-lg font-semibold text-highlighted">Gardé sans rien choisir</h2>
            <dl class="divide-y divide-default rounded-xl bg-default ring ring-default">
              <div v-for="row in plain" :key="row.key" class="grid gap-x-4 px-4 py-2.5 sm:grid-cols-[11rem_1fr]">
                <dt class="text-sm text-muted sm:pt-0.5">{{ row.label }}</dt>
                <dd class="min-w-0 text-default"><span v-for="line in valuesOf(row)" :key="line" class="line-clamp-3 break-words">{{ line }}</span></dd>
              </div>
            </dl>
          </section>
          <p class="max-w-prose text-sm text-muted">Il ne restera qu’une fiche. Actes, énigmes, journal et propositions qui citaient l’une ou l’autre la citeront. Tu pourras annuler depuis l’historique, tant que cette fiche n’a pas été modifiée depuis.</p>
        </div>
      </div>
      <footer class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-default py-3">
        <UButton size="lg" icon="i-lucide-merge" class="justify-center max-sm:w-full" :disabled="left > 0" :loading="isSaving" @click="confirm">Fusionner les deux fiches</UButton>
        <p class="text-sm text-muted" role="status">{{ left > 0 ? `${plural(left, 'choix reste', 'choix restent')} à faire.` : '' }}</p>
      </footer>
    </template>
    <div v-else-if="tree && people.length < 2" class="mt-6 rounded-xl bg-default p-8 text-center ring ring-default">
      <p class="text-lg font-semibold text-highlighted">Il n’y a plus rien à comparer</p>
      <p class="mt-1 text-muted">Une de ces deux fiches n’est plus dans l’arbre.<template v-if="people[0]"> Il reste celle de {{ displayName(people[0]) }}.</template></p>
      <UButton class="mt-4" color="neutral" variant="subtle" :to="{ name: 'duplicates', params: { treeId } }">Voir les doublons</UButton>
    </div>
    <p v-else-if="!problem" class="appear-late py-8 text-center text-muted" role="status">Comparaison des deux fiches…</p>
  </UContainer>
</template>
