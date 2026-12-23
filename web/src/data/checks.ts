import { useToast } from '@nuxt/ui/composables'
import { computed, shallowReactive, watch } from 'vue'
import { concerns, sortIssues, splitIssues, stepIssues, type CheckException, type Checks, type Issue, type Limits } from '../../../core/research/checks.ts'
import { canModify } from '../../../core/sharing/sharing.ts'
import { useAncestorFilter } from './ancestor-filter.ts'
import { api } from '../api.ts'
import { runInSlices } from '../ui/idle.ts'
import { today } from './missing.ts'
import { errorNotice, undoableNotice } from '../ui/notices.ts'
import { treeCache } from './tree-cache.ts'
import { useTreeData, type LoadedTree } from './tree-data.ts'
import { may, summaryOf } from './trees.ts'

interface Found { personOf: LoadedTree['personOf']; limits: string; issues: readonly Issue[] }
const saved = treeCache<Checks>(api.readChecks)
const found = shallowReactive(new Map<number, Found>())
/** Dernier calcul demandé pour chaque arbre : un plus ancien s'arrête. */
const running = new Map<number, Pick<Found, 'personOf' | 'limits'>>()

const same = (a: Pick<Found, 'personOf' | 'limits'> | undefined, b: Pick<Found, 'personOf' | 'limits'>) => a?.personOf === b.personOf && a.limits === b.limits
function search(tree: LoadedTree, limits: Limits) {
  const { treeId, personOf } = tree
  const job = { personOf, limits: JSON.stringify(limits) }
  if (same(found.get(treeId), job) || same(running.get(treeId), job)) return
  running.set(treeId, job)
  runInSlices(stepIssues(tree, today(), limits), () => running.get(treeId) === job, (issues) => {
    found.set(treeId, { ...job, issues })
    running.delete(treeId)
  })
}

let lastToast: string | number | undefined

/** Incohérences d'un arbre, pour qui peut les corriger. Suit le filtre « Ancêtres directs » quand il est allumé. */
export function useChecks(treeId: () => number) {
  const { tree } = useTreeData(treeId)
  const { ancestors, isKept } = useAncestorFilter(treeId)
  const toast = useToast()
  const isAllowed = computed(() => may(treeId(), canModify))
  const version = computed(() => summaryOf(treeId())?.version || undefined)
  const { value, error, retry } = saved.use(treeId, () => version.value, () => isAllowed.value)
  const checks = computed(() => (isAllowed.value ? value.value : undefined))
  watch([tree, checks], () => {
    if (tree.value && checks.value) search(tree.value, checks.value.limits)
  }, { immediate: true })

  const sorted = computed(() => {
    const issues = checks.value && found.get(treeId())?.issues
    return issues && sortIssues(issues, ancestors.value)
  })
  const split = computed(() => sorted.value && checks.value && splitIssues(isKept.value ? sorted.value.filter((one) => concerns(one, isKept.value!)) : sorted.value, checks.value.exceptions))

  const keep = (next: Checks) => saved.keep(treeId(), version.value ?? '', next)
  /** Juge un point normal, ou le signale de nouveau. Le message permet d'annuler. */
  async function setNormal(one: CheckException, isNormal: boolean, isUndo = false): Promise<void> {
    try {
      keep(await api.markCheck(treeId(), one, isNormal))
    } catch (cause) {
      return void toast.add(errorNotice(cause))
    }
    if (lastToast !== undefined) toast.remove(lastToast)
    if (isUndo) return
    lastToast = toast.add(undoableNotice(isNormal ? 'Jugé normal' : 'De nouveau à vérifier', () => setNormal(one, !isNormal, true))).id
  }
  return {
    tree,
    isAllowed,
    /** À vérifier, et jugé normal. undefined tant que le calcul n'est pas fini. */
    split,
    limits: computed(() => checks.value?.limits),
    error: computed(() => (isAllowed.value ? error.value : undefined)),
    retry,
    setNormal,
    saveLimits: async (limits: Limits) => void keep(await api.saveCheckLimits(treeId(), limits)),
  }
}
