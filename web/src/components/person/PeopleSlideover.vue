<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatSosa } from '../../../../core/tree/ancestors.ts'
import type { PeopleList } from '../../../../core/statistics/stat-source.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { formatNumber, plural } from '../../data/trees.ts'
import PersonCard from './PersonCard.vue'

/** Personnes derrière un nombre, avec le lien vers leur fiche. */
const props = defineProps<{ tree: LoadedTree; list: PeopleList | undefined; sosaOf: (id: number) => readonly bigint[] | undefined }>()
const isOpen = defineModel<boolean>('open', { required: true })
const PAGE = 60
const shown = ref(PAGE)
watch(() => props.list?.title, () => (shown.value = PAGE))
const count = computed(() => (props.list ? plural(props.list.entries.length, props.list.noun) : ''))
</script>

<template>
  <USlideover v-model:open="isOpen" :title="list?.title ?? 'Liste introuvable'" :description="list ? count : 'Les réglages ont changé.'">
    <template #body>
      <ul v-if="list" class="space-y-2">
        <li v-for="({ ids, note }, rank) in list.entries.slice(0, shown)" :key="rank">
          <div v-if="ids.length > 1" class="space-y-1.5 rounded-xl bg-elevated/50 p-2">
            <p v-if="note" class="px-1 text-sm font-medium text-toned">{{ note }}</p>
            <PersonCard v-for="id in ids" :key="id" :tree-id="tree.treeId" :person="tree.personOf.get(id)!" :sosa="formatSosa(sosaOf(id))" />
          </div>
          <PersonCard v-else :tree-id="tree.treeId" :person="tree.personOf.get(ids[0]!)!" :role="note ?? ''" :sosa="formatSosa(sosaOf(ids[0]!))" />
        </li>
      </ul>
      <div v-if="list && list.entries.length > shown" class="mt-4 text-center">
        <UButton color="neutral" variant="subtle" @click="shown += PAGE">Afficher la suite ({{ formatNumber(shown) }} sur {{ formatNumber(list.entries.length) }})</UButton>
      </div>
    </template>
  </USlideover>
</template>
