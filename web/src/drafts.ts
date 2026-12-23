import { computed, onBeforeUnmount, onMounted, shallowReactive, watch } from 'vue'
import { waitingOn, withDrafts, type DraftTree } from '../../core/drafts.ts'
import { seesProposals } from '../../core/sharing.ts'
import { api } from './api.ts'
import { stored } from './stored.ts'
import { useTreeData, type LoadedTree } from './tree-data.ts'
import { useTrees } from './trees.ts'

/** Un seul réglage pour tous les écrans : les propositions se montrent, ou pas. */
export const areDraftsShown = stored<boolean>('propositions.visibles', true, (value) => typeof value === 'boolean')

const known = shallowReactive(new Map<number, DraftTree>())
const latest = new Map<number, number>()

const NOTHING: Omit<DraftTree, 'version'> = { people: [], families: [], proposals: [] }
async function read(treeId: number, version: string) {
  const request = (latest.get(treeId) ?? 0) + 1
  latest.set(treeId, request)
  // Un échec laisse l'arbre officiel, complet sans les brouillons.
  const found = await api.readDrafts(treeId).catch(() => ({ ...NOTHING, version }))
  if (latest.get(treeId) === request) known.set(treeId, found)
}

const merged = new WeakMap<LoadedTree, { draft: DraftTree; tree: LoadedTree }>()
function mergedOf(tree: LoadedTree, draft: DraftTree): LoadedTree {
  let own = merged.get(tree)
  if (own?.draft !== draft) merged.set(tree, (own = { draft, tree: withDrafts(tree, draft) }))
  return own!.tree
}

/** L'arbre à dessiner : celui de tout le monde, plus ce qui est proposé si l'utilisateur peut en décider, ou l'a proposé, et ne l'a pas masqué. */
export function useDrawnTree(treeId: () => number) {
  const { trees, refresh } = useTrees()
  const { tree: official, error, reload } = useTreeData(treeId)
  const summary = computed(() => trees.value.find(({ id }) => id === treeId()))
  /** Propositions en attente. 0 pour qui ne peut pas les lire. */
  const count = computed(() => (summary.value && seesProposals(summary.value.access) ? summary.value.proposals : 0))
  const isShown = computed(() => areDraftsShown.value && count.value > 0)
  const reread = () => {
    if (count.value > 0) void read(treeId(), summary.value!.version)
  }
  watch([treeId, count, () => summary.value?.version], reread, { immediate: true })
  // Claude ou un proche travaille pendant que cette page reste ouverte dans un autre onglet.
  const onFocus = () => {
    if (!summary.value || !seesProposals(summary.value.access)) return
    void refresh()
    reread()
  }
  onMounted(() => window.addEventListener('focus', onFocus))
  onBeforeUnmount(() => window.removeEventListener('focus', onFocus))

  const draft = computed(() => (isShown.value ? known.get(treeId()) : undefined))
  /** Après une décision, l'arbre et ses brouillons arrivent l'un après l'autre : le dessin d'avant reste en place entre les deux. */
  const tree = computed<LoadedTree | undefined>((previous) => {
    const own = official.value
    if (!own || !isShown.value) return own
    const isSame = previous?.treeId === own.treeId
    // Au premier affichage, les brouillons arrivent avec l'arbre : le dessin se cadre une seule fois, sur le tout.
    if (!draft.value) return isSame ? previous : undefined
    if (draft.value.version === own.version) return mergedOf(own, draft.value)
    return isSame && previous.draftLinks ? previous : own
  })
  return {
    official, tree, error, reload, count, draft,
    /** Propositions sur une personne que le dessin ne montre pas de lui-même. */
    waiting: (personId: number | undefined) => (draft.value && personId !== undefined ? waitingOn(draft.value, personId).length : 0),
  }
}
