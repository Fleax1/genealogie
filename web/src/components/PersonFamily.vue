<script setup lang="ts">
import { computed } from 'vue'
import { relativesOf, type CompactPerson } from '../../../core/compact.ts'
import { pedigreeLabel } from '../../../core/labels.ts'
import type { LoadedTree } from '../tree-data.ts'
import { plural } from '../trees.ts'
import PersonCard from './PersonCard.vue'

const props = defineProps<{ tree: LoadedTree; personId: number }>()
const relatives = computed(() => relativesOf(props.tree, props.personId))
const hasSiblings = computed(() => relatives.value.siblings.length + relatives.value.halfSiblings.length > 0)
const columns = computed(() => [relatives.value.parents.length > 0, relatives.value.unions.length > 0, hasSiblings.value].filter(Boolean).length)

const bySex = (male: string, female: string, unknown: string) => ({ sex }: CompactPerson) => (sex === 'M' ? male : sex === 'F' ? female : unknown)
const parentRole = bySex('Père', 'Mère', 'Parent')
const partnerRole = bySex('Mari ou conjoint', 'Femme ou conjointe', 'Conjoint')
const siblingRole = bySex('Frère', 'Sœur', 'Frère ou sœur')
const halfSiblingRole = bySex('Demi-frère', 'Demi-sœur', 'Demi-frère ou demi-sœur')
const childRole = bySex('Fils', 'Fille', 'Enfant')
</script>

<template>
  <section aria-labelledby="family-title">
    <div class="mb-3 flex flex-wrap items-baseline gap-x-3">
      <h3 id="family-title" class="text-lg font-semibold text-highlighted">Famille</h3>
      <p v-if="columns > 0" class="text-sm text-muted">Clique sur une personne pour ouvrir sa fiche.</p>
    </div>
    <p v-if="columns === 0" class="text-sm text-muted">Aucun proche connu dans cet arbre.</p>
    <div class="grid gap-x-6 gap-y-6" :class="{ 'md:grid-cols-2': columns === 2, 'md:grid-cols-2 lg:grid-cols-3': columns === 3 }">
      <div v-if="relatives.parents.length > 0" class="space-y-4">
        <div v-for="family in relatives.parents" :key="family.familyId">
          <h4 class="mb-2 text-sm font-semibold text-highlighted">
            Parents<span v-if="pedigreeLabel(family.pedigree)" class="font-normal text-muted">, {{ pedigreeLabel(family.pedigree) }}</span>
          </h4>
          <ul v-if="family.people.length > 0" class="space-y-2">
            <li v-for="person in family.people" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="parentRole(person)" /></li>
          </ul>
          <p v-else class="text-sm text-muted">Aucun parent connu.</p>
        </div>
      </div>

      <div v-if="relatives.unions.length > 0" class="space-y-5">
        <div v-for="union in relatives.unions" :key="union.familyId">
          <h4 class="mb-2 text-sm font-semibold text-highlighted">
            {{ union.partners.length > 0 ? 'Union' : 'Enfants sans autre parent connu' }}<span v-if="union.married" class="font-normal text-muted tabular-nums">, mariage {{ union.married }}</span>
          </h4>
          <ul class="space-y-2">
            <li v-for="person in union.partners" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="partnerRole(person)" /></li>
          </ul>
          <div v-if="union.children.length > 0" :class="union.partners.length > 0 && 'mt-2 ml-4 border-l-2 border-default pl-4'">
            <p v-if="union.partners.length > 0" class="pb-1.5 text-xs text-muted">{{ plural(union.children.length, 'enfant') }}</p>
            <ul class="space-y-2">
              <li v-for="person in union.children" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="childRole(person)" /></li>
            </ul>
          </div>
        </div>
      </div>

      <div v-if="hasSiblings">
        <h4 class="mb-2 text-sm font-semibold text-highlighted">Frères et sœurs</h4>
        <ul class="space-y-2">
          <li v-for="person in relatives.siblings" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="siblingRole(person)" /></li>
          <li v-for="person in relatives.halfSiblings" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="halfSiblingRole(person)" /></li>
        </ul>
      </div>
    </div>
  </section>
</template>
