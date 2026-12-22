<script setup lang="ts">
import { computed, ref } from 'vue'
import { jobsOf } from '../../../core/compact.ts'
import { jobsIn } from '../../../core/jobs.ts'
import { lineage } from '../../../core/statistics.ts'
import type { LoadedTree } from '../tree-data.ts'
import { plural } from '../trees.ts'
import PersonLink from './PersonLink.vue'
import StatCard from './StatCard.vue'

/** Métiers le long d'une lignée, de la racine vers ses ancêtres. */
const props = defineProps<{ tree: LoadedTree; rootId: number }>()
const line = ref<'father' | 'mother'>('father')
const SHOWN = 12
const isWhole = ref(false)

const steps = computed(() =>
  lineage(props.tree, props.rootId, line.value).map((id) => {
    const person = props.tree.personOf.get(id)!
    const texts = jobsOf(person).map(({ text }) => text.trim())
    return { id, life: person.life, texts: [...new Set(texts)], keys: new Set(texts.flatMap((text) => jobsIn(text).map(({ key }) => key))) }
  }))
const rows = computed(() =>
  steps.value.map((step, rank) => {
    const next = steps.value[rank + 1]
    return { ...step, isInherited: next !== undefined && [...step.keys].some((key) => next.keys.has(key)) }
  }))
</script>

<template>
  <StatCard title="Au fil d’une lignée" help="Les métiers en remontant depuis l’individu racine, tels qu’écrits dans le fichier. Les filtres ne changent pas cette liste.">
    <template #actions>
      <UFieldGroup class="shrink-0">
        <UButton
          v-for="{ value, label, name } in [{ value: 'father' as const, label: 'Pères', name: 'De père en père' }, { value: 'mother' as const, label: 'Mères', name: 'De mère en mère' }]" :key="value" size="sm"
          :color="line === value ? 'primary' : 'neutral'" :variant="line === value ? 'subtle' : 'outline'" :aria-pressed="line === value" :aria-label="name" :title="name" @click="line = value"
        >
          {{ label }}
        </UButton>
      </UFieldGroup>
    </template>
    <ol class="text-sm" aria-label="Lignée">
      <li v-for="(row, rank) in isWhole ? rows : rows.slice(0, SHOWN)" :key="row.id" class="relative flex gap-3 pb-4 last:pb-0">
        <span v-if="rank < (isWhole ? rows.length : Math.min(rows.length, SHOWN)) - 1" class="absolute top-4 bottom-0 left-[0.3125rem] w-px bg-accented" aria-hidden="true" />
        <span class="mt-1.5 size-2.5 shrink-0 rounded-full" :class="row.keys.size > 0 ? 'bg-(--chart-main)' : 'bg-default ring-2 ring-accented ring-inset'" aria-hidden="true" />
        <div class="min-w-0">
          <p><PersonLink :tree="tree" :person-id="row.id" /> <span class="text-muted tabular-nums">{{ row.life }}</span></p>
          <p :class="row.texts.length > 0 ? 'text-default' : 'text-dimmed'">
            {{ row.texts.join(', ') || 'Métier inconnu' }}
            <UBadge v-if="row.isInherited" size="sm" variant="subtle">{{ line === 'father' ? 'comme son père' : 'comme sa mère' }}</UBadge>
          </p>
        </div>
      </li>
    </ol>
    <UButton v-if="rows.length > SHOWN && !isWhole" class="mt-3" color="neutral" variant="subtle" @click="isWhole = true">Voir les {{ plural(rows.length, 'génération') }}</UButton>
  </StatCard>
</template>
