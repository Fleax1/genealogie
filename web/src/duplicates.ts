import { useToast } from '@nuxt/ui/composables'
import { computed, shallowReactive, watch } from 'vue'
import { concernsPair, sortDuplicates, splitDuplicates, stepDuplicates, type Duplicate, type Pair } from '../../core/duplicates.ts'
import { canModify } from '../../core/sharing.ts'
import { useAncestorFilter } from './ancestor-filter.ts'
import { api } from './api.ts'
import { runInSlices } from './idle.ts'
import { useTreeData, type LoadedTree } from './tree-data.ts'
import { messageOf, useTrees } from './trees.ts'

interface Found { personOf: LoadedTree['personOf']; list: readonly Duplicate[] }
const saved = shallowReactive(new Map<number, { version: string; distinct: readonly Pair[] }>())
const errors = shallowReactive(new Map<number, string>())
const found = shallowReactive(new Map<number, Found>())
/** Dernier calcul demandé pour chaque arbre : un plus ancien s'arrête. */
const running = new Map<number, LoadedTree['personOf']>()
const pending = new Map<string, Promise<void>>()

function search(tree: LoadedTree) {
  const { treeId, personOf } = tree
  if (found.get(treeId)?.personOf === personOf || running.get(treeId) === personOf) return
  running.set(treeId, personOf)
  runInSlices(stepDuplicates(tree), () => running.get(treeId) === personOf, (list) => {
    found.set(treeId, { personOf, list })
    running.delete(treeId)
  })
}

async function read(treeId: number, version: string): Promise<void> {
  const key = `${treeId}.${version}`
  let request = pending.get(key)
  if (!request) {
    request = api.readDuplicates(treeId)
      .then(({ distinct }) => {
        saved.set(treeId, { version, distinct })
        errors.delete(treeId)
      }, (cause: unknown) => void errors.set(treeId, messageOf(cause)))
      .finally(() => pending.delete(key))
    pending.set(key, request)
  }
  await request
}

/** Rang de la dernière paire montrée, par arbre et par liste. */
export const lastRanks = new Map<string, number>()

let lastToast: string | number | undefined

/** Doublons probables d'un arbre, pour qui peut les réunir. Suit le filtre « Ancêtres directs » quand il est allumé. */
export function useDuplicates(treeId: () => number) {
  const { trees } = useTrees()
  const { tree } = useTreeData(treeId)
  const { ancestors, isKept } = useAncestorFilter(treeId)
  const toast = useToast()
  const summary = computed(() => trees.value.find(({ id }) => id === treeId()))
  const isAllowed = computed(() => summary.value !== undefined && canModify(summary.value.access))
  const version = computed(() => summary.value?.version ?? '')
  const load = () => {
    if (isAllowed.value && version.value && saved.get(treeId())?.version !== version.value) return read(treeId(), version.value)
  }
  watch([treeId, isAllowed, version], load, { immediate: true })
  watch([tree, isAllowed], () => {
    if (tree.value && isAllowed.value) search(tree.value)
  }, { immediate: true })

  const list = computed(() => {
    const own = found.get(treeId())
    // Après une fusion, l'ancienne liste citerait une fiche disparue.
    return isAllowed.value && own && own.personOf === tree.value?.personOf ? sortDuplicates(own.list, ancestors.value) : undefined
  })
  const all = computed(() => {
    const distinct = saved.get(treeId())?.distinct
    return list.value && distinct && splitDuplicates(list.value, distinct)
  })
  const split = computed(() => {
    const keep = isKept.value
    return all.value && keep ? { open: all.value.open.filter((one) => concernsPair(one, keep)), distinct: all.value.distinct.filter((one) => concernsPair(one, keep)) } : all.value
  })

  /** Retient que ce sont deux personnes, ou l'oublie. Le message permet d'annuler. */
  async function setDistinct(pair: Pair, isDistinct: boolean, isUndo = false): Promise<void> {
    try {
      saved.set(treeId(), { version: version.value, distinct: (await api.markDistinct(treeId(), pair, isDistinct)).distinct })
    } catch (cause) {
      return void toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
    }
    if (lastToast !== undefined) toast.remove(lastToast)
    if (isUndo) return
    lastToast = toast.add({
      title: isDistinct ? 'Deux personnes différentes' : 'De nouveau à comparer', color: 'success', icon: 'i-lucide-check', duration: 10_000,
      actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void setDistinct(pair, !isDistinct, true) }],
    }).id
  }
  return {
    tree,
    isAllowed,
    /** À comparer, et jugés différents. undefined tant que le calcul n'est pas fini. */
    split,
    /** Sans le filtre, pour une fiche ouverte. */
    all,
    error: computed(() => (isAllowed.value ? errors.get(treeId()) : undefined)),
    retry: load,
    setDistinct,
  }
}
