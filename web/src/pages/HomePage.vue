<script setup lang="ts">
import { isOwner as ownsTree } from '../../../core/sharing/sharing.ts'
import type { TreeSummary } from '../../../core/tree/trees.ts'
import JobProgress from '../components/tree/JobProgress.vue'
import ServerStatus from '../components/app/ServerStatus.vue'
import TreeDot from '../components/tree/TreeDot.vue'
import PedigreeIllustration from '../ui/PedigreeIllustration.vue'
import { useSession } from '../data/session.ts'
import { ACCESS_LABELS, formatDate, plural, STATUS_LABELS, useTrees } from '../data/trees.ts'

const emit = defineEmits<{ create: [] }>()
const { trees, isLoaded, loadError } = useTrees()
const { isOwner } = useSession()

/** Un import à suivre ou à confirmer passe avant la fiche de l'arbre. */
const target = ({ id, job, access, import: current }: TreeSummary) => ({
  name: ownsTree(access) && (job || !current) ? 'import' : 'tree',
  params: { treeId: id },
})
</script>

<template>
  <UContainer
    v-if="trees.length === 0"
    as="main"
    class="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[5fr_6fr] lg:gap-16"
  >
    <div class="space-y-6">
      <h1 class="text-4xl font-semibold tracking-tight text-balance text-highlighted sm:text-5xl">
        Tes arbres, réunis au même endroit
      </h1>
      <UAlert v-if="loadError" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="loadError" />
      <p v-else-if="isLoaded && !isOwner" class="max-w-prose text-lg text-pretty text-muted">Aucun arbre n’est partagé avec toi pour l’instant.</p>
      <template v-else-if="isLoaded">
        <p class="max-w-prose text-lg text-pretty text-muted">
          Crée ton premier arbre, puis importe un fichier GEDCOM ou GDZ, ou commence par une personne.
        </p>
        <UButton size="xl" icon="i-lucide-plus" @click="emit('create')">Créer un arbre</UButton>
      </template>
      <div><ServerStatus /></div>
    </div>
    <PedigreeIllustration />
  </UContainer>

  <UContainer v-else as="main" class="flex flex-1 flex-col gap-8 py-10">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">Tes arbres, réunis au même endroit</h1>
      <div v-if="isOwner" class="flex flex-wrap gap-2">
        <UButton v-if="trees.some((tree) => ownsTree(tree.access) && tree.import)" color="neutral" variant="subtle" icon="i-lucide-globe" :to="{ name: 'roadmap' }">Chercher en ligne</UButton>
        <UButton icon="i-lucide-plus" @click="emit('create')">Nouvel arbre</UButton>
      </div>
    </div>
    <UAlert v-if="loadError" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="loadError" />

    <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="tree in trees" :key="tree.id">
        <RouterLink
          :to="target(tree)"
          class="flex h-full flex-col gap-4 rounded-xl bg-default p-5 ring ring-default transition-shadow hover:shadow-md hover:ring-accented focus-visible:outline-2 focus-visible:outline-primary"
          :class="tree.status === 'archived' && 'opacity-70'"
        >
          <div class="flex items-center gap-3">
            <TreeDot :color="tree.color" />
            <h2 class="min-w-0 flex-1 truncate text-lg font-semibold text-highlighted">{{ tree.name }}</h2>
            <UBadge v-if="!ownsTree(tree.access)" color="primary" variant="subtle">{{ ACCESS_LABELS[tree.access.role] }}</UBadge>
            <UBadge v-if="tree.status !== 'active'" color="neutral" variant="subtle">{{ STATUS_LABELS[tree.status] }}</UBadge>
          </div>
          <template v-if="tree.import">
            <p class="text-sm text-default">
              {{ plural(tree.import.individuals, 'individu') }}, {{ plural(tree.import.families, 'famille') }}
            </p>
            <p class="text-sm text-muted">
              {{ tree.root ? `Racine : ${tree.root.name}` : 'Aucune racine choisie' }}<br>
              {{ ownsTree(tree.access) && tree.import.fileName === '' ? 'Commencé' : 'Importé' }} le {{ formatDate(tree.import.importedAt) }}
            </p>
          </template>
          <p v-else class="text-sm text-muted">Arbre vide.</p>
          <div v-if="tree.job" class="mt-auto">
            <JobProgress v-if="tree.job.state === 'queued' || tree.job.state === 'running'" :job="tree.job" />
            <p v-else-if="tree.job.state === 'confirm'" class="text-sm font-medium text-warning">Import à confirmer</p>
            <p v-else class="text-sm font-medium text-error">Import refusé</p>
          </div>
        </RouterLink>
      </li>
    </ul>
    <div class="mt-auto"><ServerStatus /></div>
  </UContainer>
</template>
