import { computed, shallowReactive, shallowRef, watch, type ShallowRef } from 'vue'
import { indexTree, type Marks, type TreeIndex } from '../../core/compact.ts'
import type { PersonDetails } from '../../core/person-details.ts'
import { buildSearchIndex, type SearchIndex } from '../../core/search.ts'
import { api } from './api.ts'
import { messageOf, useTrees } from './trees.ts'

/** Arbre chargé dans le navigateur. Les écrans calculent dessus, sans aller-retour avec le serveur. */
export interface LoadedTree extends TreeIndex {
  treeId: number
  /** Construit à la première recherche, ou juste après le chargement si l'appareil est libre. */
  searchIndex: () => SearchIndex
}

const KEPT_TREES = 3
const KEPT_DETAILS = 200

const loaded = shallowReactive(new Map<number, LoadedTree>())
const errors = shallowReactive(new Map<number, string>())
const pending = new Map<string, Promise<void>>()

async function load(treeId: number, importedAt: number): Promise<void> {
  if (loaded.get(treeId)?.importedAt === importedAt) return
  const key = `${treeId}.${importedAt}`
  let request = pending.get(key)
  if (!request) {
    request = read(treeId).finally(() => pending.delete(key))
    pending.set(key, request)
  }
  await request
}

async function read(treeId: number) {
  try {
    const compact = await api.readCompactTree(treeId)
    if (!compact) return
    let searchIndex: SearchIndex | undefined
    const tree: LoadedTree = {
      ...indexTree(compact),
      treeId,
      searchIndex: () => (searchIndex ??= buildSearchIndex(compact.people)),
    }
    // Remis en dernier : les premiers de la liste sont ceux qui partent.
    loaded.delete(treeId)
    loaded.set(treeId, tree)
    errors.delete(treeId)
    for (const old of [...loaded.keys()].slice(0, -KEPT_TREES)) loaded.delete(old)
    setTimeout(tree.searchIndex, 200)
  } catch (error) {
    errors.set(treeId, messageOf(error))
  }
}

/** Remplace les marquages « sans objet » d'un arbre chargé, sans le relire. */
export function replaceMarks(treeId: number, change: (marks: Marks) => Marks) {
  const tree = loaded.get(treeId)
  if (tree) loaded.set(treeId, { ...tree, marks: change(tree.marks) })
}

/** Charge l'arbre demandé et le recharge après chaque import. L'ancienne version reste affichée en attendant. */
export function useTreeData(treeId: () => number | undefined) {
  const { trees } = useTrees()
  const importedAt = computed(() => trees.value.find(({ id }) => id === treeId())?.import?.importedAt)
  const reload = () => {
    const id = treeId()
    return id !== undefined && importedAt.value !== undefined ? load(id, importedAt.value) : undefined
  }
  watch([treeId, importedAt], reload, { immediate: true })
  return {
    tree: computed(() => loaded.get(treeId() ?? 0)),
    error: computed(() => errors.get(treeId() ?? 0)),
    reload,
  }
}

const details = new Map<string, PersonDetails>()

/** Détails d'une fiche. Ceux des fiches déjà vues s'affichent tout de suite. */
export function usePersonDetails(tree: () => LoadedTree, personId: () => number) {
  const current: ShallowRef<PersonDetails | undefined> = shallowRef()
  const error = shallowRef('')
  let latest = 0
  const read = async () => {
    const request = ++latest
    const { treeId, importedAt } = tree()
    const id = personId()
    const key = `${treeId}.${importedAt}.${id}`
    error.value = ''
    current.value = details.get(key)
    if (current.value) return
    try {
      const found = await api.readPerson(treeId, id)
      details.set(key, found)
      for (const old of [...details.keys()].slice(0, -KEPT_DETAILS)) details.delete(old)
      if (request === latest) current.value = found
    } catch (cause) {
      if (request === latest) error.value = messageOf(cause)
    }
  }
  watch([tree, personId], read, { immediate: true })
  return { details: current, error, retry: read }
}
