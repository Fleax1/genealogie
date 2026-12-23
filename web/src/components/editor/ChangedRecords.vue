<script setup lang="ts">
import type { ChangedRecord } from '../../../../core/edit/changes.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import ChangeLines from './ChangeLines.vue'
import PersonLink from '../person/PersonLink.vue'

/** Fiches qu'un changement touche. `isDraft` : il n'est pas encore fait, ce qu'il ajoute ne s'ouvre donc pas. */
defineProps<{ tree: LoadedTree; records: readonly ChangedRecord[]; isDraft?: boolean }>()
const isClosed = ({ fate }: ChangedRecord, isDraft: boolean | undefined) => fate === 'removed' || fate === 'merged' || (isDraft && fate === 'added')
const isFamily = ({ lines }: ChangedRecord) => lines.some(({ label }) => label === 'Conjoint' || label === 'Enfant')
/** Une famille à un seul conjoint porte déjà son nom en titre : le redire juste dessous n'apprend rien. */
const linesOf = (record: ChangedRecord, isDraft: boolean | undefined) => {
  const others = record.lines.filter(({ label, after }) => label !== 'Conjoint' || after !== record.names[record.personIds[0]!])
  return isDraft && record.personIds.length === 1 && others.length > 0 ? others : record.lines
}
</script>

<template>
  <div class="space-y-2">
    <div v-for="record in records" :key="record.recordId" class="space-y-1.5">
      <p class="font-medium break-words text-highlighted">
        <template v-if="record.act !== undefined">Acte : <span v-if="isClosed(record, isDraft)">{{ record.act }}</span><RouterLink v-else :to="{ name: 'act', params: { treeId: tree.treeId, actId: record.recordId } }" class="rounded-sm hover:text-primary hover:underline">{{ record.act }}</RouterLink></template>
        <span v-if="isDraft && isFamily(record)" class="font-normal text-muted">Famille : </span>
        <template v-for="(id, rank) in record.personIds" :key="id"><template v-if="rank > 0"> et </template><PersonLink v-if="tree.personOf.has(id)" :tree="tree" :person-id="id" /><template v-else>{{ record.names[id] ?? 'Personne absente de l’arbre' }}</template></template><span v-if="record.fate === 'merged'" class="font-normal text-muted">, fiche fusionnée avec <PersonLink v-if="tree.personOf.has(record.into!)" :tree="tree" :person-id="record.into!" /><template v-else>{{ record.names[record.into!] ?? 'une autre' }}</template></span>
        <span v-else-if="record.fate" class="font-normal text-muted">{{ record.act !== undefined ? '' : ', fiche' }} {{ (record.fate === 'added' ? 'ajouté' : 'supprimé') + (record.act !== undefined ? '' : 'e') }}</span>
      </p>
      <ChangeLines :lines="linesOf(record, isDraft)" />
    </div>
  </div>
</template>
