import { useToast } from '@nuxt/ui/composables'
import { computed, shallowReactive, watch } from 'vue'
import { concernsPair, sortDuplicates, splitDuplicates, stepDuplicates, type Duplicate, type Pair } from '../../../core/merge/duplicates.ts'
import { canModify } from '../../../core/sharing/sharing.ts'
import { useAncestorFilter } from './ancestor-filter.ts'
import { api } from '../api.ts'
import { runInSlices } from '../ui/idle.ts'
import { errorNotice, undoableNotice } from '../ui/notices.ts'
import { treeCache } from './tree-cache.ts'
import { useTreeData, type LoadedTree } from './tree-data.ts'
import { may, summaryOf } from './trees.ts'

interface Found { personOf: LoadedTree['personOf']; list: readonly Duplicate[] }
const saved = treeCache<{ distinct: readonly Pair[] }>(api.readDuplicates)
const found = shallowReactive(new Map<number, Found>())
/** Dernier calcul demandé pour chaque arbre : un plus ancien s'arrête. */
const running = new Map<number, LoadedTree['personOf']>()

function search(tree: LoadedTree) {
  const { treeId, personOf } = tree
  if (found.get(treeId)?.personOf === personOf || running.get(treeId) === personOf) return
  running.set(treeId, personOf)
  runInSlices(stepDuplicates(tree), () => running.get(treeId) === personOf, (list) => {
    found.set(treeId, { personOf, list })
    running.delete(treeId)
  })
}

/** Rang de la dernière paire montrée, par arbre et par liste. */
export const lastRanks = new Map<string, number>()

let lastToast: string | number | undefined

/** Doublons probables d'un arbre, pour qui peut les réunir. Suit le filtre « Ancêtres directs » quand il est allumé. */
export function useDuplicates(treeId: () => number) {
  const { tree } = useTreeData(treeId)
  const { ancestors, isKept } = useAncestorFilter(treeId)
  const toast = useToast()
  const isAllowed = computed(() => may(treeId(), canModify))
  const version = computed(() => summaryOf(treeId())?.version || undefined)
  const { value, error, retry } = saved.use(treeId, () => version.value, () => isAllowed.value)
  watch([tree, isAllowed], () => {
    if (tree.value && isAllowed.value) search(tree.value)
  }, { immediate: true })

  const list = computed(() => {
    const own = found.get(treeId())
    // Après une fusion, l'ancienne liste citerait une fiche disparue.
    return isAllowed.value && own && own.personOf === tree.value?.personOf ? sortDuplicates(own.list, ancestors.value) : undefined
  })
  const all = computed(() => {
    const distinct = value.value?.distinct
    return list.value && distinct && splitDuplicates(list.value, distinct)
  })
  const split = computed(() => {
    const keep = isKept.value
    return all.value && keep ? { open: all.value.open.filter((one) => concernsPair(one, keep)), distinct: all.value.distinct.filter((one) => concernsPair(one, keep)) } : all.value
  })

  /** Retient que ce sont deux personnes, ou l'oublie. Le message permet d'annuler. */
  async function setDistinct(pair: Pair, isDistinct: boolean, isUndo = false): Promise<void> {
    try {
      saved.keep(treeId(), version.value ?? '', await api.markDistinct(treeId(), pair, isDistinct))
    } catch (cause) {
      return void toast.add(errorNotice(cause))
    }
    if (lastToast !== undefined) toast.remove(lastToast)
    if (isUndo) return
    lastToast = toast.add(undoableNotice(isDistinct ? 'Deux personnes différentes' : 'De nouveau à comparer', () => setDistinct(pair, !isDistinct, true))).id
  }
  return {
    tree,
    isAllowed,
    /** À comparer, et jugés différents. undefined tant que le calcul n'est pas fini. */
    split,
    /** Sans le filtre, pour une fiche ouverte. */
    all,
    error: computed(() => (isAllowed.value ? error.value : undefined)),
    retry,
    setDistinct,
  }
}
