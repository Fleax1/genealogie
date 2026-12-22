<script setup lang="ts">
import { computed } from 'vue'
import { relativesOf, type CompactPerson } from '../../../core/compact.ts'
import { pedigreeLabel } from '../../../core/labels.ts'
import type { LoadedTree } from '../tree-data.ts'
import { plural } from '../trees.ts'
import RelativeList from './RelativeList.vue'

const props = defineProps<{ tree: LoadedTree; personId: number }>()
const relatives = computed(() => relativesOf(props.tree, props.personId))
const isAlone = computed(() => {
  const { parents, unions, siblings, halfSiblings } = relatives.value
  return parents.length + unions.length + siblings.length + halfSiblings.length === 0
})

const bySex = (male: string, female: string, unknown: string) => ({ sex }: CompactPerson) => (sex === 'M' ? male : sex === 'F' ? female : unknown)
const parentRole = bySex('Père', 'Mère', 'Parent')
const childRole = bySex('Fils', 'Fille', 'Enfant')
</script>

<template>
  <div class="space-y-6">
    <p v-if="isAlone" class="text-sm text-muted">Aucun proche connu dans cet arbre.</p>
    <section v-for="family in relatives.parents" :key="family.familyId">
      <h3 class="mb-1.5 text-sm font-semibold text-highlighted">
        Parents<span v-if="pedigreeLabel(family.pedigree)" class="font-normal text-muted">, {{ pedigreeLabel(family.pedigree) }}</span>
      </h3>
      <RelativeList v-if="family.people.length > 0" :tree-id="tree.treeId" :people="family.people" :role-of="parentRole" />
      <p v-else class="text-sm text-muted">Aucun parent connu.</p>
    </section>

    <section v-for="union in relatives.unions" :key="union.familyId">
      <h3 class="mb-1.5 text-sm font-semibold text-highlighted">
        {{ union.partners.length > 0 ? 'Union' : 'Enfants sans autre parent connu' }}<span v-if="union.married" class="font-normal text-muted tabular-nums">, mariage {{ union.married }}</span>
      </h3>
      <RelativeList v-if="union.partners.length > 0" :tree-id="tree.treeId" :people="union.partners" />
      <div v-if="union.children.length > 0" class="mt-1" :class="union.partners.length > 0 && 'ml-1 border-l-2 border-default pl-4'">
        <p v-if="union.partners.length > 0" class="py-1 text-xs text-muted">{{ plural(union.children.length, 'enfant') }}</p>
        <RelativeList :tree-id="tree.treeId" :people="union.children" :role-of="childRole" />
      </div>
    </section>

    <section v-if="relatives.siblings.length > 0">
      <h3 class="mb-1.5 text-sm font-semibold text-highlighted">Frères et sœurs</h3>
      <RelativeList :tree-id="tree.treeId" :people="relatives.siblings" />
    </section>
    <section v-if="relatives.halfSiblings.length > 0">
      <h3 class="mb-1.5 text-sm font-semibold text-highlighted">Demi-frères et demi-sœurs</h3>
      <RelativeList :tree-id="tree.treeId" :people="relatives.halfSiblings" />
    </section>
  </div>
</template>
