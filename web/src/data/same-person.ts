import { useToast } from '@nuxt/ui/composables'
import { computed, ref } from 'vue'
import { concernsPair, keyOfPair, pairOf, sortDuplicates, type Duplicate } from '../../../core/merge/duplicates.ts'
import type { LinkState, PersonLink, TreeLinks } from '../../../core/merge/same-person.ts'
import { isOwner } from '../../../core/sharing/sharing.ts'
import type { TreeSummary } from '../../../core/tree/trees.ts'
import { useAncestorFilter } from './ancestor-filter.ts'
import { api } from '../api.ts'
import { errorNotice, undoableNotice } from '../ui/notices.ts'
import { treeCache } from './tree-cache.ts'
import type { LoadedTree } from './tree-data.ts'
import { summaryOf, useTrees } from './trees.ts'

/** Deux fiches de deux arbres, à comparer ou déjà reliées. */
export interface Match extends Duplicate {
  personId: number
  other: { treeId: number; id: number }
}
export const matchKey = (personId: number, otherId: number) => keyOfPair(pairOf(personId, otherId))

const saved = treeCache<TreeLinks>(api.readLinks)
/** Change à chaque lien écrit ici : les autres arbres relisent les leurs. */
const revision = ref(0)

const { trees } = useTrees()
/** Un changement dans un arbre peut toucher les liens des autres : fusion, réimport, suppression, accès retiré. */
const print = computed(() => `${revision.value}|${trees.value.map(({ id, version }) => `${id}.${version}`).sort().join()}`)

let lastToast: string | number | undefined

/** Liens « même personne » d'un arbre, tels que l'utilisateur peut les voir. Avec un seul arbre, il n'y a rien à lire. */
export function useLinks(treeId: () => number) {
  const toast = useToast()
  const { value: links, error, retry } = saved.use(treeId, () => print.value, () => trees.value.length > 1 && summaryOf(treeId()) !== undefined)
  const summary = computed(() => summaryOf(treeId()))
  /** Autres arbres du même propriétaire, avec quelqu'un dedans. Vide pour un invité : seul le propriétaire relie. */
  const others = computed((): TreeSummary[] =>
    (summary.value && isOwner(summary.value.access) ? trees.value.filter((one) => one.id !== treeId() && isOwner(one.access) && (one.import?.individuals ?? 0) > 0) : []))

  const stateOf = (personId: number, otherId: number): LinkState | null => {
    const isIt = (link: PersonLink) => link.personId === personId && link.other.id === otherId
    return links.value?.same.some(isIt) ? 'same' : links.value?.different.some(isIt) ? 'different' : null
  }
  /** Relie deux fiches, les dit différentes, ou l'oublie. Le message permet d'annuler. Faux si le serveur refuse. */
  async function setState(personId: number, other: Match['other'], state: LinkState | null, isUndo = false): Promise<boolean> {
    const before = stateOf(personId, other.id)
    try {
      const next = await api.linkPeople(treeId(), { personId, otherTreeId: other.treeId, otherId: other.id, state })
      revision.value++
      saved.keep(treeId(), print.value, next)
    } catch (cause) {
      toast.add(errorNotice(cause))
      return false
    }
    if (lastToast !== undefined) toast.remove(lastToast)
    if (isUndo) return true
    const title = state === 'same' ? 'Fiches reliées' : state === 'different' ? 'Deux personnes différentes' : before === 'same' ? 'Fiches déliées' : 'De nouveau à comparer'
    lastToast = toast.add(undoableNotice(title, () => setState(personId, other, before, true))).id
    return true
  }
  return { links, others, setState, error, retry }
}

/** Ce que la comparaison avec un autre arbre a trouvé. OtherTree.vue le calcule. */
export interface FoundMatches {
  own: LoadedTree['personOf']
  other: LoadedTree
  /** undefined tant que le premier calcul n'est pas fini. */
  list: readonly Duplicate[] | undefined
}

/** Rang de la dernière paire montrée, par arbre et par liste. */
export const lastRanks = new Map<string, number>()

/** Personnes à relier d'un arbre, celles qui le sont et celles jugées différentes. `found` : une entrée par autre arbre. */
export function useMatches(treeId: () => number, tree: () => LoadedTree | undefined, found: ReadonlyMap<number, FoundMatches>) {
  const { links, others, setState, error, retry } = useLinks(treeId)
  const { ancestors, isKept } = useAncestorFilter(treeId)
  const isReady = computed(() => links.value !== undefined && others.value.every(({ id }) => found.get(id)?.list))

  const fromLink = ({ personId, other }: PersonLink): Match =>
    ({ key: matchKey(personId, other.id), personIds: pairOf(personId, other.id), personId, other, isLikely: false, score: 0, reasons: [], gaps: [], parents: [] })
  const all = computed(() => {
    if (!links.value) return undefined
    const { same, different } = links.value
    const settled = new Set(different.map(({ personId, other }) => matchKey(personId, other.id)))
    // Une fiche reliée à un arbre n'y a plus rien à chercher. La liste d'avant sert le temps de refaire le calcul.
    const mine = new Set(same.map(({ personId, other }) => `${personId}.${other.treeId}`))
    const theirs = new Set(same.map(({ other }) => other.id))
    const open = others.value.flatMap(({ id }) => {
      const own = found.get(id)
      if (!own?.list || own.own !== tree()?.personOf) return []
      return own.list.flatMap((one): Match[] => {
        const [a, b] = one.personIds
        const [personId, otherId] = own.own.has(a) ? [a, b] : [b, a]
        return settled.has(one.key) || mine.has(`${personId}.${id}`) || theirs.has(otherId) ? [] : [{ ...one, personId, other: { treeId: id, id: otherId } }]
      })
    })
    const sort = (list: Match[]) => sortDuplicates(list, ancestors.value) as Match[]
    return { open: sort(open), same: sort(same.map(fromLink)), different: sort(different.map(fromLink)) }
  })
  const split = computed(() => {
    const keep = isKept.value
    if (!all.value || !keep) return all.value
    const only = (list: Match[]) => list.filter((one) => concernsPair(one, keep))
    return { open: only(all.value.open), same: only(all.value.same), different: only(all.value.different) }
  })
  return { others, all, split, isReady, setState, error, retry }
}
