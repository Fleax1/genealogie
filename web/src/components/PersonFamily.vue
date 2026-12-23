<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { relativesOf, type CompactPerson } from '../../../core/compact.ts'
import { isDraftId, isDraftLink } from '../../../core/drafts.ts'
import { pedigreeLabel } from '../../../core/labels.ts'
import type { RelativeTarget } from '../../../core/relative-choices.ts'
import type { LoadedTree } from '../tree-data.ts'
import { plural } from '../trees.ts'
import AddRelativeMenu from './AddRelativeMenu.vue'
import LinksEditor from './LinksEditor.vue'
import PersonCard from './PersonCard.vue'
import RelativeEditor from './RelativeEditor.vue'

const props = defineProps<{ tree: LoadedTree; /** L'arbre avec ce qui est proposé. */ drawn: LoadedTree; personId: number; canModify?: boolean; /** Les ajouts sont des propositions. */ canPropose?: boolean }>()
defineEmits<{ review: [personId: number] }>()
const target = ref<RelativeTarget>()
const isEditingLinks = ref(false)
watch(() => props.personId, () => {
  target.value = undefined
  isEditingLinks.value = false
})
const relatives = computed(() => relativesOf(props.drawn, props.personId))
/** Le lien avec cette personne, dans l'une de ces familles, n'est qu'une proposition. */
const isDraft = (id: number, familyId: number) => isDraftId(id) || [id, props.personId].some((one) => isDraftLink(props.drawn, familyId, one))
const isDraftSibling = (id: number) => isDraftId(id) || (props.drawn.parentFamilies.get(props.personId) ?? []).filter(({ children }) => children.includes(id)).some((family) => isDraft(id, family.id))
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
    <div class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div class="flex flex-wrap items-baseline gap-x-3">
        <h3 id="family-title" class="text-lg font-semibold text-highlighted">Famille</h3>
        <p v-if="columns > 0" class="text-sm text-muted">Clique sur une personne pour ouvrir sa fiche.</p>
      </div>
      <div v-if="canModify || canPropose" class="flex flex-wrap gap-2">
        <AddRelativeMenu :person-id="personId" :is-proposal="canPropose" @pick="target = $event" />
        <UButton v-if="canModify && columns > 0" color="neutral" variant="ghost" icon="i-lucide-link" @click="isEditingLinks = true">Modifier les liens</UButton>
      </div>
    </div>
    <p v-if="columns === 0" class="text-sm text-muted">Aucun proche connu dans cet arbre.</p>
    <div class="grid gap-x-6 gap-y-6" :class="{ 'md:grid-cols-2': columns === 2, 'md:grid-cols-2 lg:grid-cols-3': columns === 3 }">
      <div v-if="relatives.parents.length > 0" class="space-y-4">
        <div v-for="family in relatives.parents" :key="family.familyId">
          <h4 class="mb-2 text-sm font-semibold text-highlighted">
            Parents<span v-if="pedigreeLabel(family.pedigree)" class="font-normal text-muted">, {{ pedigreeLabel(family.pedigree) }}</span>
          </h4>
          <ul v-if="family.people.length > 0" class="space-y-2">
            <li v-for="person in family.people" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="parentRole(person)" :is-draft="isDraft(person.id, family.familyId)" @review="$emit('review', person.id)" /></li>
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
            <li v-for="person in union.partners" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="partnerRole(person)" :is-draft="isDraft(person.id, union.familyId)" @review="$emit('review', person.id)" /></li>
          </ul>
          <div v-if="union.children.length > 0" :class="union.partners.length > 0 && 'mt-2 ml-4 border-l-2 border-default pl-4'">
            <p v-if="union.partners.length > 0" class="pb-1.5 text-xs text-muted">{{ plural(union.children.length, 'enfant') }}</p>
            <ul class="space-y-2">
              <li v-for="person in union.children" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="childRole(person)" :is-draft="isDraft(person.id, union.familyId)" @review="$emit('review', person.id)" /></li>
            </ul>
          </div>
        </div>
      </div>

      <div v-if="hasSiblings">
        <h4 class="mb-2 text-sm font-semibold text-highlighted">Frères et sœurs</h4>
        <ul class="space-y-2">
          <li v-for="person in relatives.siblings" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="siblingRole(person)" :is-draft="isDraftSibling(person.id)" @review="$emit('review', person.id)" /></li>
          <li v-for="person in relatives.halfSiblings" :key="person.id"><PersonCard :tree-id="tree.treeId" :person="person" :role="halfSiblingRole(person)" :is-draft="isDraftId(person.id)" @review="$emit('review', person.id)" /></li>
        </ul>
      </div>
    </div>
    <template v-if="canModify">
      <RelativeEditor v-model:target="target" :tree-id="tree.treeId" :tree="tree" />
      <LinksEditor v-model:open="isEditingLinks" :tree="tree" :person-id="personId" />
    </template>
    <RelativeEditor v-else-if="canPropose" v-model:target="target" :tree-id="tree.treeId" :tree="drawn" is-proposal />
  </section>
</template>
