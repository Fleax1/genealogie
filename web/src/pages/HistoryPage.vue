<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { TreeChange, TreeHistory } from '../../../core/changes.ts'
import { displayName, ofPerson } from '../../../core/names.ts'
import { canModify } from '../../../core/sharing.ts'
import { api } from '../api.ts'
import MissingTree from '../components/MissingTree.vue'
import PersonLink from '../components/PersonLink.vue'
import { useEditing } from '../editing.ts'
import { useTreeData } from '../tree-data.ts'
import { messageOf, useTrees } from '../trees.ts'

const { trees } = useTrees()
const route = useRoute()
const treeId = Number(route.params.treeId)
const summary = computed(() => trees.value.find(({ id }) => id === treeId))
const mayRead = computed(() => summary.value !== undefined && canModify(summary.value.access))
const { tree } = useTreeData(() => treeId)
/** Garde la dernière personne pendant que la page change. */
const personId = computed<number | undefined>((previous) => (route.name === 'history' ? Number(route.query.personne) || undefined : previous))
const person = computed(() => (personId.value === undefined ? undefined : tree.value?.personOf.get(personId.value)))
const { undo } = useEditing(() => treeId)

const history = shallowRef<TreeHistory>()
const error = ref('')
const busy = ref<number | 'more'>()
let latest = 0

/** Relit le début, ou ajoute la suite. */
async function read(before?: number) {
  const request = ++latest
  error.value = ''
  try {
    const page = await api.readHistory(treeId, { person: personId.value, before })
    if (request !== latest) return
    history.value = before === undefined ? page : { ...page, changes: [...(history.value?.changes ?? []), ...page.changes] }
  } catch (cause) {
    if (request === latest) error.value = messageOf(cause)
  }
}
// Une annulation, ici ou depuis un message, change la version de l'arbre.
watch([mayRead, personId, () => summary.value?.version], () => (mayRead.value ? read() : undefined), { immediate: true })

async function readMore() {
  busy.value = 'more'
  await read(history.value?.changes.at(-1)?.id)
  busy.value = undefined
}
async function cancel({ id }: TreeChange) {
  busy.value = id
  await undo(id)
  busy.value = undefined
}

const time = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
const authorOf = ({ author, email }: TreeChange) => (author === 'me' ? 'Toi' : author === 'owner' ? 'Le propriétaire' : (email ?? 'Un invité'))
const noteOf = ({ state }: TreeChange) =>
  state === 'undone' ? 'Annulé' : state === 'replaced' ? 'Remplacé par un import' : state === 'covered' ? 'Suivi d’un changement plus récent sur la même fiche' : ''
</script>

<template>
  <MissingTree v-if="!summary" />
  <UContainer v-else as="main" class="max-w-3xl flex-1 space-y-8 py-8 sm:py-10">
    <div>
      <UButton v-if="personId !== undefined" color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'person', params: { treeId, personId } }">Retour à la fiche</UButton>
      <UButton v-else color="neutral" variant="subtle" icon="i-lucide-arrow-left" :to="{ name: 'tree', params: { treeId } }">Retour à l’arbre</UButton>
      <h1 class="mt-5 text-2xl font-semibold tracking-tight text-balance text-highlighted sm:text-3xl">Historique {{ person ? ofPerson(displayName(person)) : 'de l’arbre' }}</h1>
      <p class="mt-1 text-muted">Les changements faits dans l’appli, du plus récent au plus ancien.</p>
      <UButton v-if="personId !== undefined" class="mt-2 -ml-2.5" color="neutral" variant="ghost" :to="{ name: 'history', params: { treeId } }">Voir l’historique de tout l’arbre</UButton>
    </div>

    <p v-if="!mayRead" class="text-default">Seules les personnes qui peuvent modifier les fiches lisent l’historique.</p>
    <UAlert v-else-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => read() }]" />
    <p v-else-if="history?.changes.length === 0" class="text-default">Aucun changement pour l’instant.</p>
    <ol v-if="mayRead && history && tree && history.changes.length > 0" class="divide-y divide-default rounded-xl ring ring-default">
      <li v-for="change in history.changes" :key="change.id" class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 p-4 sm:px-5">
        <div class="min-w-0 flex-1 basis-64 space-y-2">
          <p class="text-sm text-muted">{{ authorOf(change) }}, {{ time.format(change.at) }}<template v-if="change.isUndo">, annulation</template></p>
          <div v-for="record in change.records" :key="record.recordId" class="space-y-1.5" :class="(change.state === 'undone' || change.state === 'replaced') && 'opacity-60'">
            <p class="font-medium text-highlighted">
              <template v-if="record.act !== undefined">Acte : <span v-if="record.fate === 'removed'">{{ record.act }}</span><RouterLink v-else :to="{ name: 'act', params: { treeId, actId: record.recordId } }" class="rounded-sm hover:text-primary hover:underline">{{ record.act }}</RouterLink></template>
              <template v-for="(id, rank) in record.personIds" :key="id"><template v-if="rank > 0"> et </template><PersonLink v-if="tree.personOf.has(id)" :tree="tree" :person-id="id" /><template v-else>{{ record.names[id] ?? 'Personne absente de l’arbre' }}</template></template><span v-if="record.fate" class="font-normal text-muted">{{ record.act !== undefined ? '' : ', fiche' }} {{ (record.fate === 'added' ? 'ajouté' : 'supprimé') + (record.act !== undefined ? '' : 'e') }}</span>
            </p>
            <dl class="space-y-1">
              <div v-for="(line, position) in record.lines" :key="position" class="break-words">
                <dt class="inline text-muted">{{ line.label }} : </dt>
                <dd class="inline whitespace-pre-line text-default">
                  <template v-if="line.before !== undefined && line.after !== undefined"><del class="text-muted">{{ line.before }}</del> <UIcon name="i-lucide-arrow-right" class="mx-0.5 inline-block size-3.5 align-middle text-dimmed" aria-hidden="true" /><span class="sr-only"> devient </span> <ins class="no-underline">{{ line.after }}</ins></template>
                  <template v-else-if="line.before !== undefined"><del class="text-muted">{{ line.before }}</del>, supprimé</template>
                  <template v-else><ins class="no-underline">{{ line.after }}</ins>, ajouté</template>
                </dd>
              </div>
            </dl>
          </div>
          <p v-if="noteOf(change)" class="text-sm text-muted">{{ noteOf(change) }}</p>
        </div>
        <UButton v-if="change.state === 'undoable'" color="neutral" variant="subtle" size="sm" icon="i-lucide-undo-2" :loading="busy === change.id" @click="cancel(change)">{{ change.isUndo ? 'Rétablir' : 'Annuler' }}</UButton>
      </li>
    </ol>
    <div v-if="history?.hasMore" class="text-center"><UButton color="neutral" variant="subtle" :loading="busy === 'more'" @click="readMore">Afficher la suite</UButton></div>
  </UContainer>
</template>
