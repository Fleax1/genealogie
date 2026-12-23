import { useToast } from '@nuxt/ui/composables'
import { computed, ref, shallowReactive, watch } from 'vue'
import { concernsPair, keyOfPair, pairOf, sortDuplicates, type Duplicate } from '../../core/duplicates.ts'
import type { LinkState, PersonLink, TreeLinks } from '../../core/same-person.ts'
import { isOwner } from '../../core/sharing.ts'
import type { TreeSummary } from '../../core/trees.ts'
import { useAncestorFilter } from './ancestor-filter.ts'
import { api } from './api.ts'
import type { LoadedTree } from './tree-data.ts'
import { messageOf, useTrees } from './trees.ts'

/** Deux fiches de deux arbres, à comparer ou déjà reliées. */
export interface Match extends Duplicate {
  personId: number
  other: { treeId: number; id: number }
}
export const matchKey = (personId: number, otherId: number) => keyOfPair(pairOf(personId, otherId))

const saved = shallowReactive(new Map<number, { print: string; links: TreeLinks }>())
const errors = shallowReactive(new Map<number, string>())
const pending = new Map<string, Promise<void>>()
/** Change à chaque lien écrit ici : les autres arbres relisent les leurs. */
const revision = ref(0)

const { trees } = useTrees()
/** Un changement dans un arbre peut toucher les liens des autres : fusion, réimport, suppression, accès retiré. */
const print = computed(() => `${revision.value}|${trees.value.map(({ id, version }) => `${id}.${version}`).sort().join()}`)

async function read(treeId: number, wanted: string): Promise<void> {
  const key = `${treeId}|${wanted}`
  let request = pending.get(key)
  if (!request) {
    request = api.readLinks(treeId)
      .then((links) => {
        if (print.value !== wanted) return
        saved.set(treeId, { print: wanted, links })
        errors.delete(treeId)
      }, (cause: unknown) => void errors.set(treeId, messageOf(cause)))
      .finally(() => pending.delete(key))
    pending.set(key, request)
  }
  await request
}

let lastToast: string | number | undefined

/** Liens « même personne » d'un arbre, tels que l'utilisateur peut les voir. Avec un seul arbre, il n'y a rien à lire. */
export function useLinks(treeId: () => number) {
  const toast = useToast()
  const load = () => {
    if (trees.value.length > 1 && trees.value.some(({ id }) => id === treeId()) && saved.get(treeId())?.print !== print.value) return read(treeId(), print.value)
  }
  watch([treeId, print], load, { immediate: true })
  const links = computed(() => saved.get(treeId())?.links)
  const summary = computed(() => trees.value.find(({ id }) => id === treeId()))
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
      saved.set(treeId(), { print: print.value, links: next })
    } catch (cause) {
      toast.add({ title: messageOf(cause), color: 'error', icon: 'i-lucide-triangle-alert' })
      return false
    }
    if (lastToast !== undefined) toast.remove(lastToast)
    if (isUndo) return true
    const title = state === 'same' ? 'Fiches reliées' : state === 'different' ? 'Deux personnes différentes' : before === 'same' ? 'Fiches déliées' : 'De nouveau à comparer'
    lastToast = toast.add({
      title, color: 'success', icon: 'i-lucide-check', duration: 10_000,
      actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void setState(personId, other, before, true) }],
    }).id
    return true
  }
  return { links, others, setState, error: computed(() => errors.get(treeId())), retry: load }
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
