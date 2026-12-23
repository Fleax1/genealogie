<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CompactPerson } from '../../../../core/tree/compact.ts'
import type { TreeSummary } from '../../../../core/tree/trees.ts'
import PersonPicker from '../editor/PersonPicker.vue'

/** Choisit la fiche d'un autre arbre qui parle de cette personne. La recherche part de son nom. */
const props = defineProps<{ person: CompactPerson; others: readonly TreeSummary[] }>()
const emit = defineEmits<{ choose: [otherId: number] }>()
const chosen = ref(props.others[0]!.id)
const items = computed(() => props.others.map(({ id, name }) => ({ value: id, label: name })))
// Un seul prénom : l'autre arbre n'a pas toujours les suivants.
const start = computed(() => [props.person.given.split(' ')[0], props.person.surname].filter(Boolean).join(' '))
</script>

<template>
  <div class="space-y-3">
    <USelect v-if="others.length > 1" v-model="chosen" :items="items" size="lg" class="w-full" aria-label="Arbre" />
    <p v-else class="text-default">Dans « {{ others[0]!.name }} »</p>
    <PersonPicker :key="chosen" :tree-id="chosen" :start="start" @choose="emit('choose', $event.id)" />
  </div>
</template>
