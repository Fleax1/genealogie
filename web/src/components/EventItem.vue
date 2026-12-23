<script setup lang="ts">
import { computed } from 'vue'
import { formatAge, formatDate } from '../../../core/date-format.ts'
import type { EventDetails } from '../../../core/person-details.ts'
import type { LoadedTree } from '../tree-data.ts'
import { confidenceLabel, lifeLabel } from '../../../core/labels.ts'
import AttachmentList from './AttachmentList.vue'
import PersonLink from './PersonLink.vue'

const props = defineProps<{ tree: LoadedTree; event: EventDetails; partnerIds: number[]; canEdit?: boolean; /** Ses sources se modifient. */ canCite?: boolean; /** L'utilisateur propose une correction, sans modifier. */ isProposal?: boolean }>()
defineEmits<{ edit: []; cite: []; prefer: [] }>()
const date = computed(() => (props.event.date ? formatDate(props.event.date) : props.event.datePhrase))
</script>

<template>
  <li class="relative pb-7 pl-6 last:pb-0">
    <span class="absolute top-2 left-0 size-2.5 rounded-full bg-primary ring-4 ring-(--ui-bg)" aria-hidden="true" />
    <span class="absolute top-6 -bottom-1 left-[4.5px] w-px bg-accented in-[li:last-child]:hidden" aria-hidden="true" />
    <div v-if="canEdit" class="absolute -top-1.5 right-0 flex">
      <UButton v-if="canCite" color="neutral" variant="ghost" icon="i-lucide-book-open-text" :aria-label="`Sources : ${event.label}`" title="Citer un acte" @click="$emit('cite')" />
      <UButton color="neutral" variant="ghost" icon="i-lucide-pencil" :aria-label="`${isProposal ? 'Proposer une correction' : 'Modifier'} : ${event.label}`" :title="isProposal ? 'Proposer une correction' : 'Modifier'" @click="$emit('edit')" />
    </div>
    <h4 class="font-semibold text-highlighted" :class="canEdit && 'pr-20'">
      {{ event.label }}<template v-if="event.value">&nbsp;: <span class="font-normal break-words whitespace-pre-line">{{ event.value }}</span></template>
      <UBadge v-if="event.quality" class="ml-1.5 align-text-bottom" size="sm" variant="subtle" :color="event.quality === '3' ? 'success' : event.quality === '2' ? 'info' : 'warning'" title="Niveau de confiance de la meilleure source">{{ confidenceLabel(event.quality) }}</UBadge>
      <UBadge v-if="event.isOther" class="ml-1.5 align-text-bottom" size="sm" variant="outline" color="neutral">Autre version</UBadge>
    </h4>
    <p v-if="date" class="text-default" :title="event.date && event.date !== date ? `Dans le fichier : ${event.date}` : undefined">
      {{ date.charAt(0).toUpperCase() + date.slice(1) }}<span v-if="event.date && event.datePhrase" class="text-muted"> ({{ event.datePhrase }})</span>
    </p>
    <p v-if="event.place" class="flex items-start gap-1.5 text-muted">
      <UIcon name="i-lucide-map-pin" class="mt-1 size-4 shrink-0" /> <span class="min-w-0 break-words">{{ event.place }}</span>
    </p>
    <p v-if="event.address" class="whitespace-pre-line text-muted">{{ event.address }}</p>
    <p v-if="partnerIds.length > 0" class="text-default">
      Avec <template v-for="(id, position) in partnerIds" :key="id"><template v-if="position > 0"> et </template><PersonLink :tree="tree" :person-id="id" /></template>
    </p>
    <p v-if="!date && !event.place && !event.value" class="text-sm text-muted">Date et lieu inconnus</p>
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
    <AttachmentList :tree-id="tree.treeId" :content="event" class="mt-3" />
  </li>
</template>
