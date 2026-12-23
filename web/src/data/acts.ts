import { computed, shallowRef, watch } from 'vue'
import type { ActDetails, ActList } from '../../../core/edit/acts.ts'
import { api } from '../api.ts'
import { treeCache } from './tree-cache.ts'
import { messageOf, summaryOf } from './trees.ts'

const lists = treeCache<ActList>(api.readActs)

/** Actes d'un arbre. Relus après chaque changement ; l'ancienne liste reste affichée en attendant. `isWanted` attend le premier besoin. */
export function useActs(treeId: () => number, isWanted?: () => boolean) {
  const { value: list, error, retry } = lists.use(treeId, () => summaryOf(treeId())?.version || undefined, isWanted)
  return { list, error, retry }
}

/** Un acte entier. undefined tant qu'il n'est pas lu. */
export function useAct(treeId: () => number, actId: () => number | undefined) {
  const version = computed(() => summaryOf(treeId())?.version)
  const [act, error] = [shallowRef<ActDetails>(), shallowRef('')]
  let latest = 0
  async function read() {
    const [request, id] = [++latest, actId()]
    if (act.value?.id !== id) act.value = undefined
    error.value = ''
    if (id === undefined || !version.value) return
    try {
      const found = await api.readAct(treeId(), id)
      if (request === latest) act.value = found
    } catch (cause) {
      if (request !== latest) return
      act.value = undefined
      error.value = messageOf(cause)
    }
  }
  watch([treeId, actId, version], read, { immediate: true })
  return { act, error, retry: read }
}

/** Fichiers choisis puis réduits, en attendant l'envoi. */
export interface DraftImage {
  key: number
  url: string
  title: string
  blob: Blob
}
