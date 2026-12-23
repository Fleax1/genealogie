import { computed, onScopeDispose, shallowReactive, shallowRef, watch, type ShallowRef } from 'vue'
import { indexTree, type Marks, type TreeIndex } from '../../core/compact.ts'
import type { PlaceMark } from '../../core/gazetteer.ts'
import type { PersonDetails } from '../../core/person-details.ts'
import { buildSearchIndex, searchIndexSteps, type SearchIndex } from '../../core/search.ts'
import { api } from './api.ts'
import { runInSlices } from './idle.ts'
import { messageOf, useTrees } from './trees.ts'

/** Arbre chargé dans le navigateur. Les écrans calculent dessus, sans aller-retour avec le serveur. */
export interface LoadedTree extends TreeIndex {
  treeId: number
  /** Change à chaque import et à chaque modification d'une fiche. */
  version: string
  /** Construit à la première recherche, ou juste après le chargement si l'appareil est libre. */
  searchIndex: () => SearchIndex
}

const KEPT_TREES = 3
const KEPT_DETAILS = 200

const loaded = shallowReactive(new Map<number, LoadedTree>())
/** Arbres qu'un écran montre ensemble : ils restent en mémoire tant qu'il est ouvert. */
const pinned = new Set<number>()
export function pinTree(treeId: number) {
  pinned.add(treeId)
  onScopeDispose(() => pinned.delete(treeId))
}
const errors = shallowReactive(new Map<number, string>())
const pending = new Map<string, Promise<void>>()
/** Dernière version demandée : une réponse plus ancienne, arrivée en retard, est ignorée. */
const wanted = new Map<number, string>()

async function load(treeId: number, version: string): Promise<void> {
  wanted.set(treeId, version)
  if (loaded.get(treeId)?.version === version) return
  const key = `${treeId}.${version}`
  let request = pending.get(key)
  if (!request) {
    request = read(treeId, version).finally(() => pending.delete(key))
    pending.set(key, request)
  }
  await request
}

async function read(treeId: number, version: string) {
  try {
    const compact = await api.readCompactTree(treeId)
    if (!compact || wanted.get(treeId) !== version) return
    let searchIndex: SearchIndex | undefined
    const tree: LoadedTree = {
      ...indexTree(compact),
      treeId,
      version,
      searchIndex: () => (searchIndex ??= buildSearchIndex(compact.people)),
    }
    // Remis en dernier : les premiers de la liste sont ceux qui partent.
    loaded.delete(treeId)
    loaded.set(treeId, tree)
    errors.delete(treeId)
    for (const old of [...loaded.keys()].slice(0, -KEPT_TREES)) if (!pinned.has(old)) loaded.delete(old)
    // Par petites tranches : construit d'un bloc, l'index d'un grand arbre figeait la première fiche ouverte.
    setTimeout(() => runInSlices(searchIndexSteps(compact.people), () => !searchIndex && loaded.get(treeId)?.version === version, (index) => (searchIndex ??= index)), 200)
  } catch (error) {
    errors.set(treeId, messageOf(error))
  }
}

/** Remplace les informations ignorées d'un arbre chargé, sans le relire. */
export function replaceMarks(treeId: number, change: (marks: Marks) => Marks) {
  const tree = loaded.get(treeId)
  if (tree) loaded.set(treeId, { ...tree, marks: change(tree.marks) })
}

/** Remplace la position d'un lieu dans un arbre chargé, sans le relire. */
export function replacePosition(treeId: number, place: number, mark: PlaceMark | undefined) {
  const tree = loaded.get(treeId)
  if (!tree) return
  const others = Object.fromEntries(Object.entries(tree.positions).filter(([rank]) => Number(rank) !== place))
  loaded.set(treeId, { ...tree, positions: mark ? { ...others, [place]: mark } : others })
}

/** Charge l'arbre demandé et le recharge après chaque import ou modification. L'ancienne version reste affichée en attendant. */
export function useTreeData(treeId: () => number | undefined) {
  const { trees } = useTrees()
  const version = computed(() => trees.value.find(({ id }) => id === treeId())?.version)
  const reload = () => {
    const id = treeId()
    return id !== undefined && version.value ? load(id, version.value) : undefined
  }
  watch([treeId, version], reload, { immediate: true })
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
  let shown = ''
  const read = async () => {
    const request = ++latest
    const { treeId, version } = tree()
    const id = personId()
    const key = `${treeId}.${version}.${id}`
    error.value = ''
    const known = details.get(key)
    // Après une modification, l'ancienne version reste affichée le temps de lire la nouvelle.
    current.value = known ?? (shown === `${treeId}.${id}` ? current.value : undefined)
    shown = `${treeId}.${id}`
    if (known) return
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
