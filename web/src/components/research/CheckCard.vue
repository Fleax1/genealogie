<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { isImpossible, LIMITS, LIMITS_OF, RULE_HINTS, RULE_LABELS, type CheckFact, type Issue, type Limits } from '../../../../core/research/checks.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import PersonDisc from '../person/PersonDisc.vue'
import PersonLink from '../person/PersonLink.vue'

/** Une incohérence : qui, quelles dates se contredisent, et de quoi corriger chacune. */
const props = defineProps<{ tree: LoadedTree; issue: Issue; limits: Limits; sosaOf: (id: number) => string }>()
const emit = defineEmits<{ edit: [fact: CheckFact]; limits: [] }>()

const FIRST = 8
const isWhole = ref(false)
watch(() => props.issue.key, () => (isWhole.value = false))
const facts = computed(() => (isWhole.value ? props.issue.facts : props.issue.facts.slice(0, FIRST)))
const rest = computed(() => props.issue.facts.length - facts.value.length)
const people = computed(() => props.issue.personIds.flatMap((id) => props.tree.personOf.get(id) ?? []))
const limitTexts = computed(() => (LIMITS_OF[props.issue.rule] ?? []).map((name) => `${LIMITS[name].label.toLowerCase()}, ${props.limits[name]} ${LIMITS[name].unit}`))
const linkOf = ({ personIds }: CheckFact) => ({ name: 'person', params: { treeId: props.tree.treeId, personId: personIds[0] ?? props.issue.personIds[0]! } })
</script>

<template>
  <article class="space-y-5 pb-4 outline-none" tabindex="-1" :aria-label="RULE_LABELS[issue.rule]">
    <div class="space-y-3">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 class="text-xl font-semibold text-balance text-highlighted sm:text-2xl">{{ RULE_LABELS[issue.rule] }}</h2>
        <UBadge :color="isImpossible(issue.rule) ? 'error' : 'warning'" variant="subtle">{{ isImpossible(issue.rule) ? 'Impossible' : 'Rare' }}</UBadge>
      </div>
      <ul class="flex flex-wrap gap-x-6 gap-y-2" aria-label="Personnes en cause">
        <li v-for="person in people" :key="person.id" class="flex min-w-0 items-center gap-3">
          <svg class="size-11 shrink-0" viewBox="0 0 56 56" aria-hidden="true"><PersonDisc :person="person" :sex="person.sex" :cx="28" :cy="28" :r="28" /></svg>
          <div class="min-w-0">
            <p class="break-words"><PersonLink :tree="tree" :person-id="person.id" /></p>
            <p class="text-sm text-muted tabular-nums">{{ [person.life, sosaOf(person.id)].filter(Boolean).join(' · ') }}</p>
          </div>
        </li>
      </ul>
    </div>

    <p v-if="issue.text" class="max-w-prose text-default">{{ issue.text }}</p>
    <ul class="divide-y divide-default rounded-xl bg-default ring ring-default" aria-label="Ce qui se contredit">
      <li v-for="(fact, rank) in facts" :key="rank" class="flex items-center gap-3 px-4 py-3">
        <div class="grid min-w-0 flex-1 gap-x-5 sm:grid-cols-[11rem_1fr]">
          <p v-if="fact.date" class="font-semibold text-highlighted tabular-nums">{{ fact.date }}</p>
          <div class="min-w-0" :class="!fact.date && 'sm:col-span-2'">
            <p class="break-words text-default">
              {{ fact.label }}<template v-for="(id, index) in fact.personIds" :key="id">{{ index > 0 ? ' et ' : ' ' }}<PersonLink :tree="tree" :person-id="id" /></template>
            </p>
            <p v-if="fact.note" class="text-sm font-medium" :class="!fact.at ? 'text-muted' : isImpossible(issue.rule) ? 'text-error' : 'text-warning'">{{ fact.note }}</p>
          </div>
        </div>
        <UButton v-if="fact.at" color="neutral" variant="subtle" icon="i-lucide-pencil" :aria-label="`Corriger : ${fact.label}, ${fact.date}`" @click="emit('edit', fact)"><span class="max-sm:hidden">Corriger</span></UButton>
        <UButton v-else color="neutral" variant="subtle" icon="i-lucide-user-round" :aria-label="`Ouvrir la fiche : ${fact.label}, ${fact.date}`" :to="linkOf(fact)"><span class="max-sm:hidden">Ouvrir la fiche</span></UButton>
      </li>
    </ul>
    <UButton v-if="rest > 0" color="neutral" variant="ghost" @click="isWhole = true">Voir les {{ rest }} autres</UButton>

    <div class="max-w-prose space-y-1 text-sm text-muted">
      <p>{{ RULE_HINTS[issue.rule] }}</p>
      <p v-if="limitTexts.length > 0">Seuil : {{ limitTexts.join(' ; ') }}. <button type="button" class="rounded-sm text-primary underline underline-offset-4" @click="emit('limits')">Changer</button></p>
    </div>
  </article>
</template>
