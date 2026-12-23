<script setup lang="ts">
import { computed, ref } from 'vue'
import { peopleOfCase, type Case } from '../../../../core/research/cases.ts'
import { formatDate } from '../../../../core/dates/date-format.ts'
import { eventLabel } from '../../../../core/text/labels.ts'
import { collaterals, recurringPeople, type CitedPerson, type CollateralRelation } from '../../../../core/research/recurring.ts'
import type { NextAct } from '../../../../core/research/research.ts'
import { useCitations } from '../../data/cases.ts'
import { useJournal } from '../../data/journal.ts'
import { today, useMissing } from '../../data/missing.ts'
import { entryOf } from '../../data/research.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { plural } from '../../data/trees.ts'
import ActToFind from './ActToFind.vue'
import PersonLink from '../person/PersonLink.vue'

/** Autour d'une énigme : les témoins qui reviennent, et les proches dont un acte reste à trouver. */
const props = defineProps<{ tree: LoadedTree; one: Case }>()
defineEmits<{ note: [act: NextAct, personId: number] }>()
const treeId = () => props.tree.treeId
const { citations, error, retry } = useCitations(treeId)
const { statusesOf, periodsOf } = useMissing(treeId)
const { check, isPending } = useJournal(treeId)

const PAGE = 8
const [shownWitnesses, shownKin] = [ref(PAGE), ref(PAGE)]
const witnesses = computed(() => citations.value && recurringPeople(props.tree, citations.value, peopleOfCase(props.one)))
const kin = computed(() => (statusesOf.value && periodsOf.value && !isPending.value
  ? collaterals({ tree: props.tree, statusesOf: statusesOf.value, periodsOf: periodsOf.value, today: today(), checkJournal: check.value }, props.one.personIds)
  : undefined))

const families = computed(() => new Map([...props.tree.unions.values()].flat().map((family) => [family.id, family.partners])))
const hostsOf = ({ hostId }: CitedPerson) => (props.tree.personOf.has(hostId) ? [hostId] : (families.value.get(hostId) ?? []))
const RELATIONS: Record<CollateralRelation, Record<string, string>> = {
  sibling: { M: 'Frère', F: 'Sœur', '': 'Frère ou sœur' }, half: { M: 'Demi-frère', F: 'Demi-sœur', '': 'Demi-frère ou demi-sœur' },
  child: { M: 'Fils', F: 'Fille', '': 'Enfant' }, partner: { M: 'Conjoint', F: 'Conjointe', '': 'Conjoint' },
}
const relationOf = (id: number, relation: CollateralRelation) => RELATIONS[relation][props.tree.personOf.get(id)?.sex ?? ''] ?? RELATIONS[relation]['']
</script>

<template>
  <section aria-labelledby="around-title" class="space-y-5">
    <div>
      <h2 id="around-title" class="text-xl font-semibold text-highlighted">Contourner le blocage</h2>
      <p class="max-w-prose text-muted">Quand les actes d’une personne ne disent rien, ceux de son entourage parlent parfois à sa place. Ce sont des pistes, pas des faits.</p>
    </div>
    <p v-if="one.personIds.length === 0" class="text-default">Ajoute les personnes concernées par cette énigme : l’appli cherchera autour d’elles.</p>
    <div v-else class="grid items-start gap-5 lg:grid-cols-2">
      <section aria-labelledby="witnesses-title" class="min-w-0 rounded-xl bg-default p-5 ring ring-default">
        <h3 id="witnesses-title" class="font-semibold text-highlighted">Témoins et parrains qui reviennent</h3>
        <UAlert v-if="error && !witnesses" class="mt-3" color="error" variant="subtle" :description="error" :actions="[{ label: 'Réessayer', color: 'neutral', variant: 'subtle', onClick: () => void retry() }]" />
        <p v-else-if="witnesses?.length === 0" class="mt-1 text-sm text-muted">Personne n’est cité deux fois autour d’eux. Quand tu saisis un acte, ajoute ses témoins : ceux qui reviennent apparaîtront ici.</p>
        <ul v-else-if="witnesses" class="mt-3 divide-y divide-default" aria-label="Témoins et parrains qui reviennent">
          <li v-for="found in witnesses.slice(0, shownWitnesses)" :key="found.personId ?? found.name" class="space-y-1 py-3 text-sm first:pt-0 last:pb-0">
            <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-base">
              <PersonLink v-if="found.personId !== undefined" :tree="tree" :person-id="found.personId" />
              <span v-else class="font-medium break-words text-highlighted">{{ found.name }}</span>
              <UBadge v-if="found.isKin" color="neutral" variant="subtle">Proche connu</UBadge>
              <UBadge v-else-if="found.isNamesake" color="warning" variant="subtle">Même nom de famille</UBadge>
            </p>
            <ul class="space-y-0.5 text-default">
              <li v-for="cited in found.near" :key="`${cited.hostId}.${cited.at}`">
                {{ cited.role }}<template v-if="cited.tag">, {{ eventLabel(cited.tag).toLowerCase() }}</template><template v-for="(id, rank) in hostsOf(cited)" :key="id">{{ rank > 0 ? ' et ' : ' : ' }}<PersonLink :tree="tree" :person-id="id" /></template><span v-if="cited.date" class="text-muted">, {{ formatDate(cited.date) }}</span>
              </li>
            </ul>
            <p v-if="found.elsewhere > 0" class="text-muted">Et {{ plural(found.elsewhere, 'autre acte', 'autres actes') }} ailleurs dans l’arbre.</p>
          </li>
        </ul>
        <UButton v-if="witnesses && witnesses.length > shownWitnesses" class="mt-3" color="neutral" variant="subtle" @click="shownWitnesses += PAGE">Afficher la suite</UButton>
      </section>

      <section aria-labelledby="kin-title" class="min-w-0 rounded-xl bg-default p-5 ring ring-default">
        <h3 id="kin-title" class="font-semibold text-highlighted">Proches dont un acte reste à trouver</h3>
        <p v-if="kin?.length === 0" class="mt-1 text-sm text-muted">Aucun acte à chercher chez les frères, sœurs, enfants et conjoints connus.</p>
        <ul v-else-if="kin" class="mt-3 divide-y divide-default" aria-label="Proches dont un acte reste à trouver">
          <li v-for="{ id, relation, acts } in kin.slice(0, shownKin)" :key="id" class="space-y-1 py-3 first:pt-0 last:pb-0">
            <p class="break-words"><PersonLink :tree="tree" :person-id="id" /> <span class="text-sm text-muted">{{ relationOf(id, relation) }}</span></p>
            <ActToFind :tree="tree" :act="acts[0]!" />
            <div class="-ml-2.5 flex flex-wrap gap-1 pt-1">
              <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-file-plus-2" :to="entryOf(tree.treeId, id, acts[0])">Saisir l’acte</UButton>
              <UButton color="neutral" variant="ghost" size="sm" icon="i-lucide-notebook-pen" @click="$emit('note', acts[0]!, id)">Noter un registre lu</UButton>
            </div>
          </li>
        </ul>
        <UButton v-if="kin && kin.length > shownKin" class="mt-3" color="neutral" variant="subtle" @click="shownKin += PAGE">Afficher la suite</UButton>
      </section>
    </div>
  </section>
</template>
