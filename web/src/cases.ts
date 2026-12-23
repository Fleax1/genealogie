import { computed, shallowReactive, shallowRef, watch } from 'vue'
import type { Case, CaseInput, Clue, Hypothesis } from '../../core/cases.ts'
import { displayName } from '../../core/names.ts'
import type { CitedPerson } from '../../core/recurring.ts'
import { isOwner } from '../../core/sharing.ts'
import { api, ApiError } from './api.ts'
import type { LoadedTree } from './tree-data.ts'
import { messageOf, useTrees } from './trees.ts'

const known = shallowReactive(new Map<number, Case[]>())

/** Ce que la fenêtre de saisie écrit. Sans `one`, un nouveau dossier. Sans numéro connu du dossier, un nouvel élément. */
export type CaseTarget =
  | { kind: 'case'; one?: Case; input: CaseInput }
  | { kind: 'hypothesis'; one: Case; item: Hypothesis }
  | { kind: 'clue'; one: Case; item: Clue }

export const hypothesisName = (tree: LoadedTree, { text, personId }: Hypothesis): string => {
  const person = personId === null ? undefined : tree.personOf.get(personId)
  return text || (person ? displayName(person) : 'Personne retirée de l’arbre')
}

/** Dossiers d'énigme d'un arbre, relus à chaque ouverture d'une page. Seul son propriétaire en a : pour un invité, rien n'est demandé au serveur. */
export function useCases(treeId: () => number) {
  const { trees } = useTrees()
  const isMine = computed(() => trees.value.some(({ id, access }) => id === treeId() && isOwner(access)))
  const error = shallowRef('')
  async function read() {
    const id = treeId()
    if (!isMine.value) return
    error.value = ''
    try {
      known.set(id, await api.readCases(id))
    } catch (cause) {
      error.value = messageOf(cause)
    }
  }
  watch([treeId, isMine], read, { immediate: true })

  async function open(input: CaseInput): Promise<number> {
    const { id, cases } = await api.openCase(treeId(), input)
    known.set(treeId(), cases)
    return id
  }
  /** Change la version la plus récente du dossier. Si elle a bougé ailleurs, elle est relue : l'erreur invite à recommencer. */
  async function save(id: number, change: (one: Case) => CaseInput): Promise<void> {
    const one = known.get(treeId())?.find((other) => other.id === id)
    if (!one) throw new Error('Ce dossier n’existe plus.')
    try {
      known.set(treeId(), await api.saveCase(treeId(), id, { ...change(one), revision: one.revision }))
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 409 || cause.status === 404)) await read()
      throw cause
    }
  }
  async function remove(id: number): Promise<void> {
    known.set(treeId(), await api.deleteCase(treeId(), id))
  }
  return { isMine, cases: computed(() => (isMine.value ? known.get(treeId()) : undefined)), error, retry: read, open, save, remove }
}

const citations = shallowReactive(new Map<number, { version: string; list: CitedPerson[] }>())
/** Témoins et parrains de tous les actes d'un arbre. Relus quand il change. */
export function useCitations(treeId: () => number) {
  const { trees } = useTrees()
  const version = computed(() => trees.value.find(({ id }) => id === treeId())?.version)
  const error = shallowRef('')
  async function read() {
    const [id, wanted] = [treeId(), version.value]
    if (!wanted || citations.get(id)?.version === wanted) return
    error.value = ''
    try {
      const list = await api.readCitations(id)
      if (wanted === version.value) citations.set(id, { version: wanted, list })
    } catch (cause) {
      error.value = messageOf(cause)
    }
  }
  watch([treeId, version], read, { immediate: true })
  return { citations: computed(() => citations.get(treeId())?.list), error, retry: read }
}
