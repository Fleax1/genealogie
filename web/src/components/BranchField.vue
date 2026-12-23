<script setup lang="ts">
import { computed, ref } from 'vue'
import { branchOf, SHARE_BRANCH_KINDS, type ShareBranch, type ShareBranchKind } from '../../../core/branch.ts'
import { displayName } from '../../../core/names.ts'
import { useTreeData } from '../tree-data.ts'
import { plural, SHARE_BRANCH_LABELS, useTrees } from '../trees.ts'
import PersonPicker from './PersonPicker.vue'

/** Ce qu'un invité voit : tout l'arbre (null), ou une branche. undefined tant que personne n'est choisi. */
const branch = defineModel<ShareBranch | null | undefined>({ required: true })
const props = defineProps<{ treeId: number }>()

const { trees } = useTrees()
const { tree } = useTreeData(() => props.treeId)
const extents = [
  { value: 'all', label: 'Tout l’arbre' },
  { value: 'branch', label: 'Une seule branche', description: 'À partir d’une personne. Le reste de l’arbre n’est jamais envoyé.' },
]
const kinds = SHARE_BRANCH_KINDS.map((value) => ({ value, label: SHARE_BRANCH_LABELS[value] }))

const isBranch = ref(branch.value !== null)
const kind = ref<ShareBranchKind>(branch.value?.kind ?? 'both')
const personId = ref(branch.value?.personId ?? trees.value.find(({ id }) => id === props.treeId)?.root?.id)
const isPicking = ref(false)
const person = computed(() => (personId.value === undefined ? undefined : tree.value?.personOf.get(personId.value)))
const size = computed(() => (tree.value && personId.value !== undefined ? branchOf(tree.value, { kind: kind.value, personId: personId.value })?.people.size : undefined))

function update() {
  branch.value = !isBranch.value ? null : personId.value === undefined || (tree.value && !person.value) ? undefined : { kind: kind.value, personId: personId.value }
}
function setExtent(value: unknown) {
  isBranch.value = value === 'branch'
  update()
}
function setKind(value: unknown) {
  kind.value = value as ShareBranchKind
  update()
}
function choose({ id }: { id: number }) {
  personId.value = id
  isPicking.value = false
  update()
}
</script>

<template>
  <div class="space-y-4">
    <URadioGroup :model-value="isBranch ? 'branch' : 'all'" legend="Ce que cette personne voit" :items="extents" variant="card" @update:model-value="setExtent" />
    <div v-if="isBranch" class="space-y-4 rounded-xl bg-default p-4 ring ring-default" data-testid="branch">
      <div v-if="person" class="flex flex-wrap items-center justify-between gap-3">
        <p class="min-w-0">
          <span class="font-medium break-words text-highlighted">{{ displayName(person) }}</span> <span class="text-sm text-muted tabular-nums">{{ person.life }}</span>
          <span v-if="size !== undefined" class="block text-sm text-muted">{{ plural(size, 'personne') }} dans cette branche</span>
        </p>
        <UButton color="neutral" variant="subtle" @click="isPicking = !isPicking">{{ isPicking ? 'Fermer' : 'Changer de personne' }}</UButton>
      </div>
      <p v-else class="text-default">Choisis la personne d’où part la branche.</p>
      <PersonPicker v-if="!person || isPicking" :tree-id="treeId" @choose="choose" />
      <URadioGroup :model-value="kind" legend="Avec cette personne" :items="kinds" @update:model-value="setKind" />
      <p class="text-sm text-muted">
        Les conjoints des descendants y sont. Les frères et sœurs n’y sont pas : pour partager avec un cousin, pars plutôt de votre ancêtre commun.
        Une note, une source ou une photo qui cite quelqu’un du reste de l’arbre est retirée. Le nom de l’arbre reste visible.
      </p>
    </div>
  </div>
</template>
