import { computed, type ComputedRef, type Ref } from 'vue'
import { ancestorsOf, directAncestors, generationOf, type AncestorFilter, type Ancestors } from '../../core/ancestors.ts'
import { isRecord, stored } from './stored.ts'
import { useTreeData, type LoadedTree } from './tree-data.ts'
import { formatNumber, plural, useTrees } from './trees.ts'

export type FilterSettings = AncestorFilter & { isOn: boolean }

const isGeneration = (value: unknown) => value === undefined || (Number.isInteger(value) && Number(value) > 0)
export const isSettings = (value: unknown): value is FilterSettings =>
  isRecord(value) && typeof value.isOn === 'boolean' && (value.side === undefined || value.side === 'paternal' || value.side === 'maternal') &&
  isGeneration(value.from) && isGeneration(value.to)

export const UNCERTAIN_FILIATION = 'Filiation incertaine : les numéros Sosa suivent la plus probable, ou la première notée.'

/** Un réglage par arbre, commun à tous les écrans. */
const settings = new Map<number, Ref<FilterSettings>>()
function settingsOf(treeId: number) {
  let own = settings.get(treeId)
  if (!own) settings.set(treeId, (own = stored(`ancetres-directs.${treeId}`, { isOn: false }, isSettings)))
  return own
}

/** Ascendance de la dernière racine demandée, pour chaque arbre chargé. */
const known = new WeakMap<LoadedTree, Ancestors>()
export function ancestorsIn(tree: LoadedTree, rootId: number): Ancestors {
  let ancestors = known.get(tree)
  if (ancestors?.rootId !== rootId) {
    ancestors = ancestorsOf(tree, rootId)
    known.set(tree, ancestors)
  }
  return ancestors!
}

const SHOWN_NUMBERS = 3
/** « Sosa 12 et 20 ». Vide pour qui n'est pas un ancêtre de la racine. */
export function formatSosa(numbers: readonly bigint[] | undefined): string {
  if (!numbers || numbers.length === 0) return ''
  const shown = numbers.slice(0, SHOWN_NUMBERS).map(formatNumber)
  const others = numbers.length - shown.length
  if (others > 0) return `Sosa ${shown.join(', ')} et ${plural(others, 'autre')}`
  return `Sosa ${[shown.slice(0, -1).join(', '), shown.at(-1)].filter(Boolean).join(' et ')}`
}

/** Filtre « Ancêtres directs » d'un arbre. La règle est dans core/ancestors.ts. `tree` : l'arbre dessiné, s'il porte des brouillons. */
export function useAncestorFilter(treeId: () => number | undefined, tree: ComputedRef<LoadedTree | undefined> = useTreeData(treeId).tree) {
  const { trees } = useTrees()
  const rootId = computed(() => trees.value.find(({ id }) => id === treeId())?.root?.id)
  const current = computed((): FilterSettings => (treeId() ? settingsOf(treeId()!).value : { isOn: false }))
  const isOn = computed(() => current.value.isOn && rootId.value !== undefined)
  const ancestors = computed(() => (tree.value && rootId.value !== undefined ? ancestorsIn(tree.value, rootId.value) : undefined))
  /** undefined quand le filtre est coupé. */
  const kept = computed(() => (isOn.value && ancestors.value ? directAncestors(ancestors.value, current.value) : undefined))
  return {
    settings: current,
    hasRoot: computed(() => rootId.value !== undefined),
    isOn,
    ancestors,
    kept,
    isKept: computed(() => kept.value && ((id: number) => kept.value!.has(id))),
    generations: computed(() => {
      let highest = 1
      for (const numbers of ancestors.value?.numbers.values() ?? []) highest = Math.max(highest, generationOf(numbers.at(-1)!))
      return highest
    }),
    update(change: Partial<FilterSettings>) {
      const id = treeId()
      if (id) settingsOf(id).value = { ...settingsOf(id).value, ...change }
    },
  }
}
