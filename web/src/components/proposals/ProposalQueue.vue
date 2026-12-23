<script setup lang="ts">
import { isReady, readyAmong, type ProposalSession } from '../../../../core/proposals/proposals.ts'
import { formatDate } from '../../data/trees.ts'
import NoteText from '../person/NoteText.vue'

/** Tout ce qui attend, par séance : pour s'y retrouver, et aller droit à une proposition. */
defineProps<{ sessions: readonly ProposalSession[]; current: number | undefined; passed: ReadonlySet<number>; headingOf: (session: ProposalSession) => string }>()
const isOpen = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ pick: [id: number]; all: [session: ProposalSession] }>()
</script>

<template>
  <USlideover v-model:open="isOpen" title="Propositions en attente" description="Choisis celle que tu veux lire.">
    <template #body>
      <div class="space-y-8">
        <section v-for="session in sessions" :key="session.id" class="space-y-3" :aria-label="headingOf(session)">
          <div class="space-y-1">
            <h3 class="font-semibold break-words text-highlighted">{{ headingOf(session) }}</h3>
            <p class="text-sm text-muted">{{ session.from === 'claude' ? `Séance de Claude du ${formatDate(session.createdAt)}, connexion « ${session.linkName} »` : `Depuis le ${formatDate(session.createdAt)}` }}</p>
            <NoteText v-if="session.summary" :text="session.summary" class="pt-1 text-sm" />
          </div>
          <ul class="divide-y divide-default overflow-hidden rounded-xl bg-default ring ring-default">
            <li v-for="one in session.proposals" :key="one.id">
              <button
                type="button" class="flex min-h-11 w-full items-start justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                :class="one.id === current ? 'bg-primary/10 font-medium text-highlighted' : 'text-default'" :aria-current="one.id === current || undefined" @click="emit('pick', one.id)"
              >
                <span class="min-w-0 break-words">{{ one.title }}</span>
                <UBadge v-if="!isReady(one)" size="sm" color="warning" variant="subtle" class="shrink-0">{{ one.isStale ? 'Périmée' : 'Bloquée' }}</UBadge>
                <UBadge v-else-if="passed.has(one.id)" size="sm" color="neutral" variant="subtle" class="shrink-0">Passée</UBadge>
              </button>
            </li>
          </ul>
          <UButton v-if="readyAmong(session.proposals).length > 1" color="neutral" variant="subtle" size="sm" icon="i-lucide-check-check" @click="emit('all', session)">Valider les {{ readyAmong(session.proposals).length }}</UButton>
        </section>
      </div>
    </template>
  </USlideover>
</template>
