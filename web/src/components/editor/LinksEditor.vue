<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { relativesOf } from '../../../../core/tree/compact.ts'
import { displayName, ofPerson } from '../../../../core/text/names.ts'
import { pedigreeChoice, type PedigreeChoice, type RelativeEdit } from '../../../../core/edit/relatives.ts'
import { useEditing } from '../../data/editing.ts'
import type { LoadedTree } from '../../data/tree-data.ts'
import { messageOf } from '../../data/trees.ts'
import PedigreeSelect from './PedigreeSelect.vue'

/** Nature des filiations, et liens à défaire. Aucune fiche n'est supprimée ici. */
const props = defineProps<{ tree: LoadedTree; personId: number }>()
const isOpen = defineModel<boolean>('open', { required: true })
const { relate } = useEditing(() => props.tree.treeId)

const relatives = computed(() => relativesOf(props.tree, props.personId))
const name = computed(() => displayName(props.tree.personOf.get(props.personId)))
const list = (people: readonly { given: string; surname: string }[]) => people.map(displayName).join(' et ')

interface Removal {
  key: string
  edit: RelativeEdit
  question: string
  consequence: string
}
const removal = ref<Removal>()
const error = ref('')
const isSaving = ref(false)
watch([isOpen, () => props.tree], () => {
  removal.value = undefined
  error.value = ''
})

const fromParents = ({ familyId, people }: (typeof relatives.value.parents)[number]): Removal => ({
  key: `parents.${familyId}`,
  edit: { kind: 'unlink', personId: props.personId, familyId, role: 'child' },
  question: people.length > 0 ? `Détacher ${name.value} de ${list(people)} ?` : `Retirer ${name.value} de cette fratrie ?`,
  consequence: 'Les frères et sœurs restent avec ces parents.',
})
const fromChild = (familyId: number, child: Parameters<typeof displayName>[0] & { id: number }, partners: string): Removal => ({
  key: `enfant.${familyId}.${child.id}`,
  edit: { kind: 'unlink', personId: child.id, familyId, role: 'child' },
  question: `Détacher ${displayName(child)} ?`,
  consequence: partners ? `Ce ne sera plus l’enfant ${ofPerson(name.value)}, ni ${ofPerson(partners)}.` : `Ce ne sera plus l’enfant ${ofPerson(name.value)}.`,
})
const fromUnion = ({ familyId, children }: (typeof relatives.value.unions)[number], partner: Parameters<typeof displayName>[0] & { id: number }): Removal => ({
  key: `union.${familyId}.${partner.id}`,
  edit: { kind: 'unlink', personId: partner.id, familyId, role: 'partner' },
  question: `Retirer ${displayName(partner)} de cette union ?`,
  consequence: children.length > 0 ? `${displayName(partner)} ne sera plus parent de ${list(children)}.` : 'Leurs deux fiches restent dans l’arbre.',
})

async function send(edit: RelativeEdit, title: string) {
  if (isSaving.value) return
  isSaving.value = true
  error.value = ''
  try {
    await relate(props.tree, edit, title)
    removal.value = undefined
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
const setPedigree = (familyId: number, pedigree: PedigreeChoice | undefined) =>
  pedigree && send({ kind: 'pedigree', personId: props.personId, familyId, pedigree }, 'Filiation modifiée')
const isEmpty = computed(() => relatives.value.parents.length + relatives.value.unions.length === 0)
</script>

<template>
  <UModal v-model:open="isOpen" :title="`Liens de famille ${ofPerson(name)}`" description="Détacher deux personnes ne supprime aucune fiche.">
    <template #body>
      <div class="space-y-6">
        <p v-if="isEmpty" class="text-muted">Aucun lien de famille.</p>
        <section v-for="family in relatives.parents" :key="family.familyId" class="space-y-3">
          <h3 class="font-medium text-highlighted">{{ family.people.length > 0 ? `Enfant de ${list(family.people)}` : 'Parents encore inconnus' }}</h3>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <PedigreeSelect :model-value="pedigreeChoice(family.pedigree)" label="Nature de la filiation" :disabled="isSaving" @update:model-value="setPedigree(family.familyId, $event)" />
            <UButton color="error" variant="ghost" icon="i-lucide-unlink" @click="removal = fromParents(family)">Détacher de ces parents</UButton>
          </div>
        </section>
        <section v-for="union in relatives.unions" :key="union.familyId" class="space-y-2 border-t border-default pt-5 first:border-0 first:pt-0">
          <h3 class="font-medium text-highlighted">{{ union.partners.length > 0 ? `Union avec ${list(union.partners)}` : 'Enfants sans autre parent connu' }}</h3>
          <ul class="space-y-1">
            <li v-for="partner in union.partners" :key="partner.id" class="flex items-center justify-between gap-3">
              <span class="min-w-0 break-words text-default">{{ displayName(partner) }}</span>
              <UButton color="error" variant="ghost" icon="i-lucide-unlink" :aria-label="`Retirer ${displayName(partner)} de cette union`" @click="removal = fromUnion(union, partner)">Retirer</UButton>
            </li>
            <li v-for="child in union.children" :key="child.id" class="flex items-center justify-between gap-3">
              <span class="min-w-0 break-words text-default">{{ displayName(child) }} <span class="text-sm text-muted">enfant</span></span>
              <UButton color="error" variant="ghost" icon="i-lucide-unlink" :aria-label="`Détacher ${displayName(child)}`" @click="removal = fromChild(union.familyId, child, list(union.partners))">Détacher</UButton>
            </li>
          </ul>
        </section>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </div>
    </template>
    <template #footer>
      <div v-if="removal" class="w-full space-y-3">
        <UAlert color="warning" variant="subtle" icon="i-lucide-triangle-alert" :title="removal.question" :description="`${removal.consequence} Tu pourras annuler depuis l’historique.`" />
        <div class="flex justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="removal = undefined">Garder</UButton>
          <UButton color="error" :loading="isSaving" @click="send(removal.edit, 'Lien retiré')">Confirmer</UButton>
        </div>
      </div>
      <div v-else class="flex w-full justify-end"><UButton color="neutral" variant="subtle" @click="isOpen = false">Fermer</UButton></div>
    </template>
  </UModal>
</template>
