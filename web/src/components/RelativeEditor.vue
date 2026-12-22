<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { SEXES } from '../../../core/edit.ts'
import { sexLabel } from '../../../core/labels.ts'
import { displayName } from '../../../core/names.ts'
import { asksPedigree, blankPerson, familyChoices, initialPedigree, relativeEdit, relativeTitle, suggestPerson, type FamilyChoices, type RelativeTarget } from '../../../core/relative-choices.ts'
import type { NewPerson, PedigreeChoice } from '../../../core/relatives.ts'
import type { SearchablePerson } from '../../../core/search.ts'
import { useEditing } from '../editing.ts'
import type { LoadedTree } from '../tree-data.ts'
import { messageOf } from '../trees.ts'
import DateField from './DateField.vue'
import PedigreeSelect from './PedigreeSelect.vue'
import PersonPicker from './PersonPicker.vue'
import PlaceField from './PlaceField.vue'

/** Ajoute un proche, nouveau ou déjà dans l'arbre. « first » : première personne d'un arbre commencé sans fichier. */
const props = defineProps<{ treeId: number; tree?: LoadedTree | undefined }>()
const target = defineModel<RelativeTarget | 'first' | undefined>('target', { required: true })
const router = useRouter()
const { relate, start } = useEditing(() => props.treeId)

/** Copie de la cible : le contenu reste affiché pendant que la fenêtre se ferme. */
const shown = ref<RelativeTarget | 'first'>()
const relative = computed(() => (shown.value === 'first' ? undefined : shown.value))
const mode = ref<'new' | 'known'>('new')
const person = ref<NewPerson>(blankPerson())
const chosen = ref<SearchablePerson>()
const family = ref<string>()
const union = ref<string>()
const pedigree = ref<PedigreeChoice>('birth')
const marriage = ref({ date: '', place: '' })
const error = ref('')
const isSaving = ref(false)
/** Ce que l'appli a rempli elle-même : tant que rien n'y change, un autre choix de famille peut le refaire. */
let suggested = ''
const initial = ref('')

// Une liste déroulante veut des textes : « new » pour une nouvelle famille.
const NEW = 'new'
const toItem = (id: number | null | undefined) => (id === undefined ? undefined : id === null ? NEW : String(id))
const fromItem = (item: string | undefined) => (item === undefined ? undefined : item === NEW ? null : Number(item))
const itemsOf = ({ choices }: FamilyChoices) => choices.map(({ familyId, label }) => ({ value: toItem(familyId)!, label }))

const families = computed<FamilyChoices>(() => (props.tree && relative.value ? familyChoices(props.tree, relative.value) : { choices: [], initial: null }))
const familyId = computed(() => fromItem(family.value))
/** Un parent déjà dans l'arbre, avec une ou plusieurs unions : l'enfant peut rejoindre l'une d'elles. */
const unions = computed<FamilyChoices | undefined>(() => {
  if (!props.tree || !chosen.value || mode.value !== 'known' || relative.value?.kind !== 'parent' || familyId.value !== null) return undefined
  const found = familyChoices(props.tree, { kind: 'child', of: chosen.value.id })
  return found.choices.length > 1 ? found : undefined
})
const hasPedigree = computed(() => relative.value !== undefined && asksPedigree(relative.value, familyId.value))
const familyLabel = computed(() => ({ parent: 'Quels parents ?', partner: 'Quelle union ?', child: 'De quelle union ?', sibling: 'Quels parents en commun ?' })[relative.value?.kind ?? 'child'])

const state = () => JSON.stringify([mode.value, person.value, chosen.value?.id, family.value, union.value, pedigree.value, marriage.value])
const isDirty = computed(() => state() !== initial.value)

function suggest() {
  if (!props.tree || !relative.value) return
  if (JSON.stringify(person.value) === suggested) {
    person.value = suggestPerson(props.tree, relative.value, familyId.value)
    suggested = JSON.stringify(person.value)
  }
  pedigree.value = initialPedigree(props.tree, relative.value, familyId.value)
}
watch(target, (next) => {
  if (!next) return
  shown.value = next
  mode.value = 'new'
  person.value = blankPerson()
  suggested = JSON.stringify(person.value)
  chosen.value = union.value = undefined
  marriage.value = { date: '', place: '' }
  error.value = ''
  family.value = toItem(families.value.initial)
  suggest()
  initial.value = state()
})
watch(unions, (next) => {
  union.value = toItem(next?.initial)
})
function chooseFamily(item: string) {
  family.value = item
  suggest()
}

const title = computed(() => (shown.value === 'first' ? 'Première personne de l’arbre' : props.tree && relative.value ? relativeTitle(props.tree, relative.value) : ''))
const NONE = 'none'
const sexItems = [{ value: NONE, label: sexLabel('') }, ...SEXES.map((value) => ({ value, label: sexLabel(value) }))]
const modeItems = [{ value: 'new', label: 'Nouvelle personne' }, { value: 'known', label: 'Déjà dans l’arbre' }]

async function send() {
  if (isSaving.value) return
  error.value = ''
  const isNew = mode.value === 'new'
  if (isNew && person.value.given.trim() === '' && person.value.surname.trim() === '') error.value = 'Donne au moins un prénom ou un nom de famille.'
  else if (!isNew && !chosen.value) error.value = 'Choisis une personne dans la liste.'
  else if (relative.value && (familyId.value === undefined || (unions.value && union.value === undefined))) error.value = 'Dis de quelle union il s’agit.'
  if (error.value) return
  isSaving.value = true
  try {
    if (relative.value) {
      const name = displayName(isNew ? person.value : chosen.value)
      const answers = {
        familyId: familyId.value!, who: isNew ? { person: person.value } : { id: chosen.value!.id }, pedigree: pedigree.value, marriage: marriage.value,
        union: unions.value && fromItem(union.value),
      }
      await relate(props.tree!, relativeEdit(relative.value, answers), `${name}, ${isNew ? 'fiche ajoutée' : 'lien ajouté'}`)
    } else {
      // L'écran d'où l'on part peut avoir déjà disparu avec l'arbre vide : la suite ne passe pas par lui.
      const { personId } = await start(person.value)
      await router.push({ name: 'family', params: { treeId: props.treeId, personId } })
    }
    target.value = undefined
  } catch (cause) {
    error.value = messageOf(cause)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <!-- Un clic à côté ne fait pas perdre une saisie commencée. -->
  <UModal :open="target !== undefined" :title="title" :dismissible="!isDirty" @update:open="!$event && (target = undefined)">
    <template #body>
      <form id="relative-form" class="space-y-5" @submit.prevent="send">
        <URadioGroup v-if="relative" v-model="mode" :items="modeItems" orientation="horizontal" variant="table" legend="Qui ajouter ?" :ui="{ legend: 'sr-only', fieldset: 'w-full', item: 'flex-1' }" />

        <template v-if="mode === 'known' && tree">
          <div v-if="chosen" class="flex items-center justify-between gap-3 rounded-lg bg-elevated px-4 py-3">
            <p class="min-w-0"><span class="font-medium break-words text-highlighted">{{ displayName(chosen) }}</span> <span class="text-sm text-muted tabular-nums">{{ chosen.life }}</span></p>
            <UButton color="neutral" variant="outline" size="sm" @click="chosen = undefined">Changer</UButton>
          </div>
          <PersonPicker v-else :tree-id="treeId" :except="relative?.of" @choose="chosen = $event" />
        </template>

        <UFormField v-if="families.choices.length > 1" :label="familyLabel">
          <USelect :model-value="family" :items="itemsOf(families)" size="lg" class="w-full" placeholder="Choisis dans la liste" @update:model-value="chooseFamily(String($event))" />
        </UFormField>
        <UFormField v-if="unions && chosen" :label="`De quelle union de ${displayName(chosen)} ?`">
          <USelect v-model="union" :items="itemsOf(unions)" size="lg" class="w-full" placeholder="Choisis dans la liste" />
        </UFormField>

        <template v-if="mode === 'new'">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Prénoms"><UInput v-model="person.given" size="lg" class="w-full" autocomplete="off" autofocus /></UFormField>
            <UFormField label="Nom de famille"><UInput v-model="person.surname" size="lg" class="w-full" autocomplete="off" /></UFormField>
          </div>
          <UFormField label="Sexe">
            <USelect :model-value="person.sex || NONE" :items="sexItems" class="w-48" @update:model-value="person.sex = $event === NONE ? '' : String($event)" />
          </UFormField>
          <div class="grid gap-4 sm:grid-cols-2">
            <DateField v-model="person.birth.date" label="Date de naissance" />
            <PlaceField v-model="person.birth.place" label="Lieu de naissance" :places="tree?.places ?? []" />
          </div>
          <USwitch v-model="person.isDead" label="Cette personne est décédée" />
          <div v-if="person.isDead" class="grid gap-4 sm:grid-cols-2">
            <DateField v-model="person.death.date" label="Date de décès" is-brief />
            <PlaceField v-model="person.death.place" label="Lieu de décès" :places="tree?.places ?? []" is-brief />
          </div>
        </template>

        <div v-if="relative?.kind === 'partner'" class="grid gap-4 border-t border-default pt-5 sm:grid-cols-2">
          <DateField v-model="marriage.date" label="Date du mariage" is-brief />
          <PlaceField v-model="marriage.place" label="Lieu du mariage" :places="tree?.places ?? []" is-brief />
        </div>
        <UFormField v-if="hasPedigree" label="Filiation" :help="pedigree === 'uncertain' ? 'Le lien reste signalé comme à vérifier.' : undefined">
          <PedigreeSelect v-model="pedigree" />
        </UFormField>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-triangle-alert" :description="error" />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="target = undefined">Annuler</UButton>
        <UButton type="submit" form="relative-form" :loading="isSaving">{{ mode === 'known' ? 'Relier' : 'Ajouter' }}</UButton>
      </div>
    </template>
  </UModal>
</template>
