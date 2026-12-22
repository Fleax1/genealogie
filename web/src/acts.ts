import { computed, shallowReactive, shallowRef, watch } from 'vue'
import type { ActDetails, ActList } from '../../core/acts.ts'
import { api } from './api.ts'
import { messageOf, useTrees } from './trees.ts'

const lists = shallowReactive(new Map<number, { version: string; list: ActList }>())

/** Actes d'un arbre. Relus après chaque changement ; l'ancienne liste reste affichée en attendant. `isWanted` attend le premier besoin. */
export function useActs(treeId: () => number, isWanted: () => boolean = () => true) {
  const { trees } = useTrees()
  const version = computed(() => trees.value.find(({ id }) => id === treeId())?.version)
  const error = shallowRef('')
  async function read() {
    const [id, wanted] = [treeId(), version.value]
    if (!isWanted() || !wanted || lists.get(id)?.version === wanted) return
    error.value = ''
    try {
      const list = await api.readActs(id)
      if (wanted === version.value) lists.set(id, { version: wanted, list })
    } catch (cause) {
      error.value = messageOf(cause)
    }
  }
  watch([treeId, version, isWanted], read, { immediate: true })
  return { list: computed(() => lists.get(treeId())?.list), error, retry: read }
}

/** Un acte entier. undefined tant qu'il n'est pas lu. */
export function useAct(treeId: () => number, actId: () => number | undefined) {
  const { trees } = useTrees()
  const version = computed(() => trees.value.find(({ id }) => id === treeId())?.version)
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
/** Images envoyées avec un acte, en une fois. Le serveur en refuse davantage. */
export const MAX_IMAGES = 6
