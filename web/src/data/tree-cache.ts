import { computed, shallowReactive, watch } from 'vue'
import { messageOf } from '../api.ts'

/**
 * Données d'un arbre lues à part, gardées tant qu'il ne change pas. Tous les écrans partagent la même lecture. L'ancienne
 * valeur reste affichée pendant qu'une plus récente arrive, et une réponse en retard ne remplace jamais ce qui l'a dépassée.
 */
export function treeCache<Value>(request: (treeId: number) => Promise<Value>) {
  const known = shallowReactive(new Map<number, { version: string; value: Value }>())
  const errors = shallowReactive(new Map<number, string>())
  /** Lecture en cours de chaque arbre. Une autre version ou une écriture la dépasse. */
  const pending = new Map<number, { version: string; done: Promise<void> }>()

  function read(treeId: number, version: string): Promise<void> {
    const current = pending.get(treeId)
    if (current?.version === version) return current.done
    errors.delete(treeId)
    const isLatest = () => pending.get(treeId) === reading
    const reading = {
      version,
      done: request(treeId).then((value) => {
        if (isLatest()) known.set(treeId, { version, value })
      }, (cause: unknown) => {
        if (isLatest()) errors.set(treeId, messageOf(cause))
      }).finally(() => {
        if (isLatest()) pending.delete(treeId)
      }),
    }
    pending.set(treeId, reading)
    return reading.done
  }

  /** Garde ce que le serveur vient de rendre après une écriture. */
  function keep(treeId: number, version: string, value: Value): void {
    pending.delete(treeId)
    errors.delete(treeId)
    known.set(treeId, { version, value })
  }

  /** Lit l'arbre montré, et le relit quand `version` change. Rien n'est demandé tant que `isWanted` est faux. */
  function use(treeId: () => number, version: () => string | undefined, isWanted: () => boolean = () => true) {
    const load = () => {
      const [id, wanted] = [treeId(), version()]
      if (isWanted() && wanted !== undefined && known.get(id)?.version !== wanted) return read(id, wanted)
    }
    watch([treeId, version, isWanted], load, { immediate: true })
    return { value: computed(() => known.get(treeId())?.value), error: computed(() => errors.get(treeId())), retry: load }
  }
  return { use, keep }
}
