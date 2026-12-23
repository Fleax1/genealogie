import { useToast } from '@nuxt/ui/composables'
import { computed, shallowReactive, watch } from 'vue'
import { concerns, sortIssues, splitIssues, stepIssues, type CheckException, type Checks, type Issue, type Limits } from '../../core/checks.ts'
import { canModify } from '../../core/sharing.ts'
import { useAncestorFilter } from './ancestor-filter.ts'
import { api } from './api.ts'
import { today } from './missing.ts'
import { useTreeData, type LoadedTree } from './tree-data.ts'
import { messageOf, useTrees } from './trees.ts'

/** Temps de calcul avant de rendre la main à l'écran, en millisecondes. Un arbre ordinaire tient dans le premier. */
const SLICE = 12
/** La suite attend que l'écran n'ait rien à faire, sinon ouvrir une fiche d'un grand arbre ralentit. Safari n'a pas toujours cette fonction. */
const whenIdle = (run: (end: number) => void) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback((idle) => run(performance.now() + (idle.didTimeout ? SLICE : Math.min(SLICE, idle.timeRemaining()))), { timeout: 500 })
  else setTimeout(() => run(performance.now() + SLICE))
}

interface Found { personOf: LoadedTree['personOf']; limits: string; issues: readonly Issue[] }
const saved = shallowReactive(new Map<number, { version: string; checks: Checks }>())
const errors = shallowReactive(new Map<number, string>())
const found = shallowReactive(new Map<number, Found>())
/** Dernier calcul demandé pour chaque arbre : un plus ancien s'arrête. */
const running = new Map<number, Pick<Found, 'personOf' | 'limits'>>()
const pending = new Map<string, Promise<void>>()

const same = (a: Pick<Found, 'personOf' | 'limits'> | undefined, b: Pick<Found, 'personOf' | 'limits'>) => a?.personOf === b.personOf && a.limits === b.limits
function search(tree: LoadedTree, limits: Limits) {
  const { treeId, personOf } = tree
  const job = { personOf, limits: JSON.stringify(limits) }
  if (same(found.get(treeId), job) || same(running.get(treeId), job)) return
  running.set(treeId, job)
  const steps = stepIssues(tree, today(), limits)
  const run = (end: number) => {
    if (running.get(treeId) !== job) return
    while (performance.now() < end) {
      const { done, value } = steps.next()
      if (!done) continue
      found.set(treeId, { ...job, issues: value })
      running.delete(treeId)
      return
    }
    whenIdle(run)
  }
  run(performance.now() + SLICE)
}

async function read(treeId: number, version: string): Promise<void> {
  const key = `${treeId}.${version}`
  let request = pending.get(key)
  if (!request) {
    request = api.readChecks(treeId)
      .then((checks) => {
        saved.set(treeId, { version, checks })
        errors.delete(treeId)
      }, (cause: unknown) => void errors.set(treeId, messageOf(cause)))
      .finally(() => pending.delete(key))
    pending.set(key, request)
  }
  await request
}

let lastToast: string | number | undefined

/** Incohérences d'un arbre, pour qui peut les corriger. Suit le filtre « Ancêtres directs » quand il est allumé. */
export function useChecks(treeId: () => number) {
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
  const checks = computed(() => (isAllowed.value ? saved.get(treeId())?.checks : undefined))
  watch([tree, checks], () => {
    if (tree.value && checks.value) search(tree.value, checks.value.limits)
  }, { immediate: true })

  const sorted = computed(() => {
    const issues = checks.value && found.get(treeId())?.issues
    return issues && sortIssues(issues, ancestors.value)
  })
  const split = computed(() => sorted.value && checks.value && splitIssues(isKept.value ? sorted.value.filter((one) => concerns(one, isKept.value!)) : sorted.value, checks.value.exceptions))

  const keep = (next: Checks) => saved.set(treeId(), { version: version.value, checks: next })
  const fail = (cause: unknown) => toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
  /** Juge un point normal, ou le signale de nouveau. Le message permet d'annuler. */
  async function setNormal(one: CheckException, isNormal: boolean, isUndo = false): Promise<void> {
    try {
      keep(await api.markCheck(treeId(), one, isNormal))
    } catch (cause) {
      return void fail(cause)
    }
    if (lastToast !== undefined) toast.remove(lastToast)
    if (isUndo) return
    lastToast = toast.add({
      title: isNormal ? 'Jugé normal' : 'De nouveau à vérifier', color: 'success', icon: 'i-lucide-check', duration: 10_000,
      actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void setNormal(one, !isNormal, true) }],
    }).id
  }
  return {
    tree,
    isAllowed,
    /** À vérifier, et jugé normal. undefined tant que le calcul n'est pas fini. */
    split,
    limits: computed(() => checks.value?.limits),
    error: computed(() => (isAllowed.value ? errors.get(treeId()) : undefined)),
    retry: load,
    setNormal,
    saveLimits: async (limits: Limits) => void keep(await api.saveCheckLimits(treeId(), limits)),
  }
}
