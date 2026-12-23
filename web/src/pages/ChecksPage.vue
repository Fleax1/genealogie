<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { formatSosa } from '../../../core/tree/ancestors.ts'
import { CHECK_RULES, RULE_LABELS, type CheckFact, type CheckRule } from '../../../core/research/checks.ts'
import { dateInputText } from '../../../core/dates/date-input.ts'
import { useAncestorFilter } from '../data/ancestor-filter.ts'
import { api } from '../api.ts'
import { useChecks } from '../data/checks.ts'
import CheckCard from '../components/research/CheckCard.vue'
import CheckLimits from '../components/research/CheckLimits.vue'
import MissingTree from '../components/research/MissingTree.vue'
import RecordEditor from '../components/editor/RecordEditor.vue'
import type { EditTarget } from '../data/editing.ts'
import { useTreeData } from '../data/tree-data.ts'
import { errorNotice } from '../ui/notices.ts'
import { summaryOf } from '../data/trees.ts'

/** Incohérences d'un arbre, une à la fois : corriger une date, juger le cas normal, ou passer au suivant. */
const route = useRoute()
const router = useRouter()
const toast = useToast()
const treeId = Number(route.params.treeId)
const summary = computed(() => summaryOf(treeId))
const { error: treeError, reload } = useTreeData(() => treeId)
const { tree, isAllowed, split, limits, error, retry, setNormal, saveLimits } = useChecks(() => treeId)
const { ancestors, isOn } = useAncestorFilter(() => treeId)
const sosaOf = (id: number) => formatSosa(ancestors.value?.numbers.get(id))
const problem = computed(() => (tree.value ? error.value : treeError.value))
const again = () => {
  void reload()
  void retry()
}

// Le choix en cours est dans l'adresse : un aller-retour vers une fiche le retrouve. La page le garde pendant qu'elle change.
const query = computed<Record<string, unknown>>((previous) => (route.name === 'checks' ? route.query : (previous ?? {})))
const isNormalView = computed(() => query.value.vue === 'normaux')
const all = computed(() => (isNormalView.value ? split.value?.normal : split.value?.open) ?? [])
const rule = computed<CheckRule | 'all'>(() => {
  const asked = CHECK_RULES.find((one) => one === query.value.sorte)
  return asked && all.value.some((one) => one.rule === asked) ? asked : 'all'
})
const kinds = computed(() => {
  const counts = new Map<CheckRule, number>()
  for (const one of all.value) counts.set(one.rule, (counts.get(one.rule) ?? 0) + 1)
  return [{ value: 'all', label: `Tous les contrôles (${all.value.length})` }, ...CHECK_RULES.flatMap((value) => (counts.has(value) ? [{ value, label: `${RULE_LABELS[value]} (${counts.get(value)})` }] : []))]
})
const list = computed(() => (rule.value === 'all' ? all.value : all.value.filter((one) => one.rule === rule.value)))
/** Rang du dernier point montré : quand il est réglé, le suivant prend sa place. */
let lastRank = 0
const rank = computed(() => {
  const at = list.value.findIndex(({ key }) => key === query.value.point)
  return at >= 0 ? at : Math.min(lastRank, list.value.length - 1)
})
watch(rank, (at) => (lastRank = Math.max(0, at)), { immediate: true, flush: 'sync' })
const shown = computed(() => list.value[rank.value])

const go = (change: Record<string, string | undefined>) => router.replace({ query: { vue: query.value.vue as string | undefined, sorte: rule.value === 'all' ? undefined : rule.value, point: undefined, ...change } })
const card = useTemplateRef('card')
/** Le clavier et la lecture à voix haute suivent le point affiché. */
const focusShown = () => void nextTick(() => (card.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true }))
async function move(step: 1 | -1) {
  const { length } = list.value
  if (length < 2) return
  await go({ point: list.value[(rank.value + step + length) % length]!.key })
  focusShown()
}
function pickRule(value: string) {
  lastRank = 0
  void go({ sorte: value === 'all' ? undefined : value })
}
function show(vue: 'normaux' | undefined) {
  lastRank = 0
  void go({ vue, sorte: undefined })
}

const isBusy = ref(false)
async function judge() {
  const one = shown.value
  if (!one || isBusy.value) return
  isBusy.value = true
  await setNormal(one, !isNormalView.value)
  isBusy.value = false
  focusShown()
}

const isTuning = ref(false)
const target = shallowRef<EditTarget>()
/** Ouvre la saisie de cet événement, sans quitter la page. Il a pu changer entre-temps : la fiche s'ouvre alors. */
async function edit({ at }: CheckFact) {
  if (!at || isBusy.value) return
  isBusy.value = true
  try {
    const { editable } = await api.readPerson(treeId, at.personId)
    const record = editable?.find(({ recordId }) => recordId === at.recordId)
    // Le champ de saisie porte la date en français.
    const date = dateInputText(at.raw).trim()
    const event = record?.events.find(({ input }) => input.tag === at.tag && input.date === date)
    if (record && event) target.value = { kind: 'event', record, at: event.at, input: event.input }
    else await router.push({ name: 'person', params: { treeId, personId: at.personId } })
  } catch (cause) {
    toast.add(errorNotice(cause))
  } finally {
    isBusy.value = false
  }
}

function onKey(event: KeyboardEvent) {
  const from = event.target as HTMLElement | null
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isTuning.value || target.value || !shown.value) return
  if (from?.closest('input, textarea, select, [contenteditable], [role="dialog"], [role="combobox"], [role="listbox"], [role="menu"]')) return
  if (event.key === 'ArrowRight') void move(1)
  else if (event.key === 'ArrowLeft') void move(-1)
  else if (event.key.toLowerCase() === 'n') void judge()
  else return
  event.preventDefault()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="contents">
    <MissingTree v-if="!summary" />
    <UContainer v-else as="main" class="flex min-h-0 flex-1 flex-col gap-4 pt-3">
      <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <UButton v-if="isNormalView" color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour aux points à vérifier" @click="show(undefined)" />
        <UButton v-else color="neutral" variant="subtle" icon="i-lucide-arrow-left" aria-label="Retour à l’arbre" :to="{ name: 'tree', params: { treeId } }" />
        <h1 class="font-semibold text-highlighted" :class="shown && 'max-sm:sr-only'">{{ isNormalView ? 'Jugés normaux' : 'Incohérences' }}</h1>
        <p v-if="shown" class="shrink-0 text-sm text-default tabular-nums" role="status">{{ rank + 1 }} sur {{ list.length }}</p>
        <div v-if="isAllowed && split" class="ml-auto flex shrink-0 gap-1">
          <UButton v-if="!isNormalView && split.normal.length > 0" color="neutral" variant="ghost" icon="i-lucide-check-check" :aria-label="`Jugés normaux (${split.normal.length})`" @click="show('normaux')"><span class="max-sm:hidden">Jugés normaux ({{ split.normal.length }})</span></UButton>
          <UButton color="neutral" variant="ghost" icon="i-lucide-sliders-horizontal" aria-label="Seuils" @click="isTuning = true"><span class="max-sm:hidden">Seuils</span></UButton>
        </div>
        <USelect v-if="all.length > 1 && kinds.length > 2" :model-value="rule" :items="kinds" class="w-full sm:w-72" aria-label="Sorte de contrôle" @update:model-value="pickRule(String($event))" />
      </div>

      <UAlert v-if="problem" class="shrink-0" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="problem" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: again }]" />
      <p v-if="!isAllowed" class="text-default">Seules les personnes qui peuvent modifier les fiches voient les incohérences.</p>
      <template v-else-if="tree && limits && shown">
        <div class="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-1">
          <CheckCard ref="card" class="max-w-3xl" :tree="tree" :issue="shown" :limits="limits" :sosa-of="sosaOf" @edit="edit" @limits="isTuning = true" />
        </div>
        <!-- Les boutons ne changent pas de place d'un point à l'autre. -->
        <footer class="flex shrink-0 items-center gap-2 border-t border-default py-3">
          <UButton color="neutral" variant="subtle" size="lg" :icon="isNormalView ? 'i-lucide-undo-2' : 'i-lucide-check'" class="justify-center max-sm:flex-1" :loading="isBusy" @click="judge">{{ isNormalView ? 'Signaler de nouveau' : 'C’est normal' }}<UKbd class="max-lg:hidden pointer-coarse:hidden" aria-hidden="true">N</UKbd></UButton>
          <div class="ml-auto flex gap-2 max-sm:flex-1">
            <UButton color="neutral" variant="ghost" size="lg" icon="i-lucide-chevron-left" aria-label="Revenir au précédent" :disabled="list.length < 2" @click="move(-1)" />
            <UButton size="lg" trailing-icon="i-lucide-chevron-right" class="justify-center max-sm:flex-1" :disabled="list.length < 2" @click="move(1)">Suivant</UButton>
          </div>
        </footer>
      </template>
      <div v-else-if="split" class="mt-6 space-y-4 rounded-xl bg-default p-8 text-center ring ring-default">
        <p class="text-lg font-semibold text-highlighted">{{ isNormalView ? 'Rien n’est jugé normal' : 'Aucune incohérence' }}</p>
        <p class="mx-auto max-w-prose text-muted">{{ isNormalView ? 'Un cas que tu juges normal se range ici.' : isOn ? 'Rien ne se contredit parmi les ancêtres directs. Coupe le filtre pour voir tout l’arbre.' : 'Aucune date ne se contredit dans cet arbre. Une date qui manque se trouve dans « Lacunes ».' }}</p>
      </div>
      <p v-else-if="!problem" class="appear-late py-8 text-center text-muted" role="status">{{ summary.import ? 'Vérification de l’arbre…' : 'Cet arbre est vide.' }}</p>
    </UContainer>
    <CheckLimits v-if="limits" v-model:open="isTuning" :limits="limits" :save="saveLimits" />
    <RecordEditor v-if="tree && isAllowed" v-model:target="target" :tree="tree" :partners-of="() => []" />
  </div>
</template>
