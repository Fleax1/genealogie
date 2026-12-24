<script setup lang="ts">
import { computed } from 'vue'
import { formatAge, splitDate } from '../../../../core/dates/date-format.ts'
import type { EventDetails } from '../../../../core/tree/person-details.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { confidenceLabel, lifeLabel } from '../../../../core/text/labels.ts'
import AttachmentList from '../acts/AttachmentList.vue'
import LifeStep from './LifeStep.vue'
import PersonLink from './PersonLink.vue'

const props = defineProps<{ tree: LoadedTree; event: EventDetails; partnerIds: number[]; canEdit?: boolean; /** Ses sources se modifient. */ canCite?: boolean; /** L'utilisateur propose une correction, sans modifier. */ isProposal?: boolean }>()
defineEmits<{ edit: []; cite: []; prefer: [] }>()
const date = computed(() => (props.event.date ? splitDate(props.event.date) : { text: props.event.datePhrase ?? '' }))
const hasDate = computed(() => Boolean(props.event.date ?? props.event.datePhrase))
const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** Le texte d'origine, au survol, quand il dit autre chose que l'affichage. */
const raw = computed(() => (props.event.date && props.event.date !== (date.value.text || date.value.year) ? `Dans le fichier : ${props.event.date}` : undefined))
</script>

<template>
  <LifeStep :year="date.year">
    <div v-if="canEdit" class="absolute -top-1.5 right-0 flex">
      <UButton v-if="canCite" color="neutral" variant="ghost" icon="i-lucide-book-open-text" :ui="{ leadingIcon: 'text-dimmed' }" :aria-label="`Sources : ${event.label}`" title="Citer un acte" @click="$emit('cite')" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-pencil" :ui="{ leadingIcon: 'text-dimmed' }" :aria-label="`${isProposal ? 'Proposer une correction' : 'Modifier'} : ${event.label}`" :title="isProposal ? 'Proposer une correction' : 'Modifier'" @click="$emit('edit')" />
    </div>
    <h4 class="font-semibold text-highlighted" :class="canEdit && 'pr-18'">
      {{ event.label }}<template v-if="event.value">&nbsp;: <span class="font-normal break-words whitespace-pre-line">{{ event.value }}</span></template>
      <UBadge v-if="event.quality" class="ml-1.5 align-text-bottom" size="sm" variant="subtle" :color="event.quality === '3' ? 'success' : event.quality === '2' ? 'info' : 'warning'" title="Niveau de confiance de la meilleure source">{{ confidenceLabel(event.quality) }}</UBadge>
      <UBadge v-if="event.isOther" class="ml-1.5 align-text-bottom" size="sm" variant="outline" color="neutral">Autre version</UBadge>
    </h4>
    <p v-if="hasDate || event.place" class="break-words text-muted">
      <span v-if="hasDate" :title="raw">{{ upperFirst(date.text) }}<span v-if="date.isSplit" class="sr-only">{{ ` ${date.year}` }}</span><template v-if="event.date && event.datePhrase"> ({{ event.datePhrase }})</template></span><template v-if="event.place"><template v-if="date.text || (event.date && event.datePhrase)">, </template><span>{{ event.place }}</span></template>
    </p>
    <p v-if="event.address" class="whitespace-pre-line text-muted">{{ event.address }}</p>
    <p v-if="partnerIds.length > 0" class="text-default">
      Avec <template v-for="(id, position) in partnerIds" :key="id"><template v-if="position > 0"> et </template><PersonLink :tree="tree" :person-id="id" /></template>
    </p>
    <p v-if="event.adopterIds" class="text-default">
      Par <template v-for="(id, position) in event.adopterIds" :key="id"><template v-if="position > 0"> et </template><PersonLink :tree="tree" :person-id="id" /></template>
    </p>
    <p v-if="!hasDate && !event.place && !event.value" class="text-sm text-muted">Date et lieu inconnus</p>
    <p v-if="event.age" class="text-sm text-muted">Âge : {{ formatAge(event.age) }}</p>
    <p v-if="event.cause" class="text-sm text-muted">Cause : {{ event.cause }}</p>
    <ul v-if="event.associates.length > 0" class="mt-1 space-y-0.5 text-sm">
      <li v-for="(associate, position) in event.associates" :key="position">
        <span class="text-muted">{{ associate.role }} : </span>
        <PersonLink v-if="associate.personId !== undefined" :tree="tree" :person-id="associate.personId" />
        <span v-if="associate.name" class="text-default"> {{ associate.name }}</span>
        <span v-if="associate.life" class="text-muted">, {{ associate.life === 'dead' && tree.personOf.get(associate.personId ?? 0)?.sex === 'F' ? 'décédée' : lifeLabel(associate.life) }}</span>
      </li>
    </ul>
    <UButton v-if="event.isOther && canEdit && !isProposal" class="mt-1 -ml-2.5" color="neutral" variant="ghost" size="sm" icon="i-lucide-arrow-up-to-line" @click="$emit('prefer')">Préférer cette version</UButton>
    <AttachmentList :tree-id="tree.treeId" :content="event" class="mt-2" />
  </LifeStep>
</template>
