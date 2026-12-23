<script setup lang="ts">
import { computed } from 'vue'
import { ROLE_LABELS, STATE_LABELS, type CitedRow, type CitedState } from '../../../../core/edit/act-form.ts'
import { CITED_ROLES, type CitedPerson, type CitedRole } from '../../../../core/edit/act-entry.ts'
import { ofPerson } from '../../../../core/text/names.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import WhoField from './WhoField.vue'

/** Une personne citée par l'acte : qui, son rôle, si elle est en vie, et son métier. */
const props = defineProps<{ tree: LoadedTree; principals: readonly { name: string; surname: string }[]; autofocus?: boolean }>()
const row = defineModel<CitedRow>({ required: true })
const search = defineModel<string>('search', { default: '' })
defineEmits<{ remove: [] }>()

const isRelative = computed(() => ['father', 'mother', 'spouse'].includes(row.value.role))
const title = computed(() => (row.value.isParent ? `${ROLE_LABELS[row.value.role]} ${ofPerson(props.principals[row.value.of]?.name || 'cette personne')}` : 'Personne citée'))
const roles = CITED_ROLES.map((value) => ({ value, label: ROLE_LABELS[value] }))
const states = computed(() => (Object.keys(STATE_LABELS) as CitedState[]).filter((one) => row.value.isParent || one !== 'absent').map((value) => ({ value, label: STATE_LABELS[value] })))
const surname = computed(() => (row.value.role === 'father' ? props.principals[row.value.of]?.surname : undefined))
function setWho(who: CitedPerson['who'] | undefined) {
  row.value.who = who
  // Un parent que l'on vient de nommer est cité.
  if (who && row.value.state === 'absent') row.value.state = 'cited'
  if (!who && row.value.isParent) row.value.state = 'absent'
}
</script>

<template>
  <fieldset class="space-y-3 rounded-lg bg-default p-4 ring ring-default" :class="row.isParent && row.state === 'absent' && 'bg-muted/40'">
    <legend class="sr-only">{{ title }}</legend>
    <div class="flex items-center justify-between gap-2">
      <p v-if="row.isParent" class="font-medium text-highlighted" aria-hidden="true">{{ title }}</p>
      <USelect v-else :model-value="row.role" :items="roles" class="w-44" aria-label="Rôle" @update:model-value="row.role = $event as CitedRole" />
      <UButton v-if="!row.isParent" color="neutral" variant="ghost" size="sm" icon="i-lucide-x" aria-label="Retirer cette personne" title="Retirer" @click="$emit('remove')" />
    </div>
    <WhoField v-model:search="search" :model-value="row.who" :tree="tree" :label="title" :surname="surname" can-name :knows-sex="row.role === 'father' || row.role === 'mother'" :autofocus="autofocus" @update:model-value="setWho" />
    <div v-if="row.who" class="grid gap-3 sm:grid-cols-2">
      <USelect v-model="row.state" :items="states" size="lg" class="w-full" :aria-label="`${title} : cité, vivant ou décédé`" />
      <UInput v-if="!('name' in row.who) && row.state !== 'absent'" v-model="row.job" size="lg" class="w-full" autocomplete="off" aria-label="Métier dans l’acte" placeholder="Métier dans l’acte" />
      <UInput v-if="row.role === 'other'" v-model="row.words" size="lg" class="w-full" autocomplete="off" aria-label="Rôle en toutes lettres" placeholder="Quel rôle ? Par exemple : oncle" />
      <USelect
        v-if="isRelative && !row.isParent && principals.length > 1" :model-value="String(row.of)" :items="principals.map(({ name }, rank) => ({ value: String(rank), label: ofPerson(name || 'cette personne') }))" size="lg" class="w-full"
        aria-label="De qui ?" @update:model-value="row.of = Number($event)"
      />
    </div>
  </fieldset>
</template>
