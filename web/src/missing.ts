import { useToast } from '@nuxt/ui/composables'
import { computed, ref, type Ref } from 'vue'
import type { AncestorFilter } from '../../core/ancestors.ts'
import { gregorianToJdn } from '../../core/calendars.ts'
import { assessFacts, FIELD_LABELS, FIELD_STATES, gapsOf, isMissingField, MISSING_FIELDS, type FieldState, type MissingField, type Statuses, withMarks } from '../../core/missing.ts'
import { searchPeriods, type Periods } from '../../core/periods.ts'
import { PLACE_EVENTS, type MissingFilter, type MissingSort, type PlaceEvent } from '../../core/missing-list.ts'
import { isSettings } from './ancestor-filter.ts'
import { api } from './api.ts'
import { isRecord, stored } from './stored.ts'
import { replaceMarks, useTreeData, type LoadedTree } from './tree-data.ts'
import { messageOf, plural } from './trees.ts'

export const STATE_LOOKS: Record<FieldState, { icon: string; color: string }> = {
  missing: { icon: 'i-lucide-circle-x', color: 'text-error' },
  vague: { icon: 'i-lucide-circle-dashed', color: 'text-warning' },
  complete: { icon: 'i-lucide-circle-check', color: 'text-primary' },
  ignored: { icon: 'i-lucide-bell-off', color: 'text-dimmed' },
  none: { icon: 'i-lucide-minus', color: 'text-dimmed' },
}

/** Aujourd'hui, en jour julien. */
export function today(): number {
  const now = new Date()
  return gregorianToJdn(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

/** États d'après le fichier, pour chaque import. Un marquage garde les mêmes personnes : rien n'est recalculé. */
const assessed = new WeakMap<LoadedTree['personOf'], (id: number) => Statuses>()
function assessedIn(tree: LoadedTree) {
  let factsOf = assessed.get(tree.personOf)
  if (!factsOf) assessed.set(tree.personOf, (factsOf = assessFacts(tree, today())))
  return withMarks(factsOf, tree.marks)
}

const searched = new WeakMap<LoadedTree['personOf'], ReturnType<typeof searchPeriods>>()
function periodsIn(tree: LoadedTree): (id: number) => Periods {
  let search = searched.get(tree.personOf)
  if (!search) searched.set(tree.personOf, (search = searchPeriods(tree, today())))
  const statusesOf = assessedIn(tree)
  return (id) => search(id, statusesOf(id))
}

/** Colonnes affichées. Une colonne masquée ne compte pas dans les pastilles des arbres. */
export const shownFields = stored<MissingField[]>('lacunes.colonnes', [...MISSING_FIELDS], (value): value is MissingField[] => Array.isArray(value) && value.every(isMissingField))
export const isSpotlit = stored<boolean>('lacunes.en-evidence', false, (value) => typeof value === 'boolean')

export const gapText = (gaps: readonly string[] = []) =>
  gaps.length > 0 ? `${plural(gaps.length, 'information manquante', 'informations manquantes')} : ${gaps.join(', ').toLowerCase()}` : ''

const isFilter = (value: unknown): value is MissingFilter =>
  isRecord(value) && typeof value.name === 'string' && typeof value.place === 'string' && PLACE_EVENTS.includes(value.event as PlaceEvent) && isRecord(value.states) &&
  Object.entries(value.states).every(([field, states]) => isMissingField(field) && Array.isArray(states) && states.every((one) => FIELD_STATES.includes(one)))

export const emptyFilter = (): MissingFilter => ({ name: '', place: '', event: 'any', states: {} })

/** Filtre enregistré, commun à tous les arbres. */
export interface SavedFilter {
  label: string
  filter: MissingFilter
  /** Réglages du filtre « Ancêtres directs ». null : il est coupé. */
  ancestors: AncestorFilter | null
}
export const savedFilters = stored<SavedFilter[]>('lacunes.filtres', [], (value): value is SavedFilter[] =>
  Array.isArray(value) && value.every((one) => isRecord(one) && typeof one.label === 'string' && isFilter(one.filter) && (one.ancestors === null || (isRecord(one.ancestors) && isSettings({ ...one.ancestors, isOn: true })))))

/** Filtre en cours, par arbre : il survit à un aller-retour vers une fiche et à un rechargement. */
const filters = new Map<number, Ref<MissingFilter>>()
export function filterOf(treeId: number) {
  let own = filters.get(treeId)
  if (!own) filters.set(treeId, (own = stored(`lacunes.${treeId}`, emptyFilter(), isFilter)))
  return own
}
export const missingSort = ref<MissingSort>({ by: 'name' })

let lastToast: string | number | undefined
export function useMissing(treeId: () => number) {
  const { tree } = useTreeData(treeId)
  const toast = useToast()
  /** Ignore une information pour ces personnes, ou la signale de nouveau. Pour plusieurs personnes, le message permet d'annuler. Faux en cas d'échec, déjà annoncé. */
  async function mark(ids: readonly number[], field: MissingField, isMarked: boolean): Promise<boolean> {
    const id = treeId()
    try {
      await api.markField(id, ids, field, isMarked)
    } catch (cause) {
      toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
      return false
    }
    replaceMarks(id, (marks) => {
      const changed = ids.map((person) => {
        const others = (marks[person] ?? []).filter((one) => one !== field)
        return [person, isMarked ? [...others, field] : others]
      })
      return { ...marks, ...Object.fromEntries(changed) }
    })
    if (ids.length > 1) {
      // Un seul message à la fois : le bouton « Annuler » porte sur le dernier changement.
      if (lastToast !== undefined) toast.remove(lastToast)
      lastToast = toast.add({
        title: isMarked ? 'Information ignorée' : 'Information de nouveau signalée', description: `${FIELD_LABELS[field]}, ${plural(ids.length, 'personne')}`,
        color: 'success', icon: 'i-lucide-check', duration: 10_000, actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void mark(ids, field, !isMarked) }],
      }).id
    }
    return true
  }
  const statusesOf = computed(() => tree.value && assessedIn(tree.value))
  return {
    tree,
    statusesOf,
    /** Où chercher ce qui manque ou reste imprécis. */
    periodsOf: computed(() => tree.value && periodsIn(tree.value)),
    isSpotlit,
    /** Rien pour une personne seulement proposée. */
    gapLabels: (id: number) => (statusesOf.value && tree.value?.personOf.has(id) ? gapsOf(statusesOf.value(id), shownFields.value).map((field) => FIELD_LABELS[field]) : []),
    mark,
  }
}
