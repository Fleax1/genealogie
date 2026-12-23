<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { isDraftId } from '../../../../core/tree/drafts.ts'
import { displayName } from '../../../../core/text/names.ts'
import type { SearchablePerson } from '../../../../core/tree/search.ts'
import PersonDisc from './PersonDisc.vue'

/** Une personne dans une liste : la toucher ouvre sa fiche. */
const props = defineProps<{ treeId: number; person: SearchablePerson; role?: string; sosa?: string | undefined; /** Personne ou lien seulement proposés. */ isDraft?: boolean; /** Commune, après les années. */ place?: string; /** Dans une liste rangée par nom. */ hasBoldSurname?: boolean }>()
defineEmits<{ review: [] }>()
/** Sans fiche à ouvrir, elle montre sa proposition. */
const hasSheet = computed(() => !isDraftId(props.person.id))
</script>

<template>
  <component
    :is="hasSheet ? RouterLink : 'button'" v-bind="hasSheet ? { to: { name: 'person', params: { treeId, personId: person.id } } } : { type: 'button' }"
    class="group flex h-full min-h-14 items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
    :class="[isDraft && 'draft-box', !hasSheet && 'w-full cursor-pointer text-left']" @click="!hasSheet && $emit('review')"
  >
    <svg class="size-11 shrink-0" viewBox="0 0 44 44" aria-hidden="true"><PersonDisc :person="person" :sex="person.sex" :cx="22" :cy="22" :r="22" /></svg>
    <!-- Le rôle se lit d'abord, et s'affiche sous le nom. -->
    <span class="flex min-w-0 flex-1 flex-wrap text-sm text-muted">
      <span v-if="role" class="order-2">{{ role }}<template v-if="isDraft">, proposition</template><template v-if="person.life">,&nbsp;</template></span>
      <span class="order-1 w-full text-base font-medium break-words text-highlighted group-hover:text-primary"><template v-if="hasBoldSurname && person.surname"><span class="font-normal">{{ `${person.given} ` }}</span><span class="font-semibold">{{ person.surname }}</span></template><template v-else>{{ displayName(person) }}</template></span>
      <span v-if="person.life || place" class="order-3 tabular-nums">{{ [person.life, place].filter(Boolean).join(', ') }}</span>
    </span>
    <span v-if="sosa" class="shrink-0 text-sm text-muted tabular-nums">{{ sosa }}</span>
  </component>
</template>
