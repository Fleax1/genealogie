import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { SamePair } from '../../../core/merge/copy-people.ts'
import { relativesOf } from '../../../core/tree/compact.ts'
import type { Duplicate, Pair } from '../../../core/merge/duplicates.ts'
import { stepMatches, type TreeLinks } from '../../../core/merge/same-person.ts'
import { runInSlices } from '../ui/idle.ts'
import type { LoadedTree } from './tree-data.ts'

/** Une personne à copier, et une fiche de l'arbre d'arrivée qui parle peut-être d'elle. */
export interface CopyMatch extends SamePair {
  key: string
  isLikely: boolean
  score: number
  reasons: string[]
  gaps: string[]
  /** Faux pour un proche qui n'est pas copié : la copie peut quand même lui être rattachée. */
  isChosen: boolean
  /** undefined : l'utilisateur n'a pas encore répondu. */
  isSame: boolean | undefined
}

/**
 * Cherche dans l'arbre d'arrivée les personnes que l'on s'apprête à copier. Une ressemblance presque sûre est cochée d'avance,
 * et sert à en trouver d'autres ; une ressemblance possible attend une réponse. Tout reste visible, et modifiable.
 */
export function useCopyMatches(from: () => LoadedTree | undefined, to: () => LoadedTree | undefined, links: () => TreeLinks | undefined, chosen: () => ReadonlySet<number>) {
  const answers = ref(new Map<string, boolean>())
  const found = shallowRef<CopyMatch[]>([])
  const isComparing = ref(false)
  let latest = 0
  let last: (LoadedTree | undefined)[] = []

  const linked = computed(() => (links()?.same ?? []).flatMap(({ personId, other }): Pair[] => (other.treeId === to()?.treeId ? [[personId, other.id]] : [])))
  const settled = computed(() => new Set((links()?.different ?? []).map(({ personId, other }) => `${personId}-${other.id}`)))
  /** Parents, conjoints et enfants des personnes choisies. */
  const around = computed(() => {
    const tree = from()
    if (!tree) return new Set<number>()
    return new Set([...chosen()].flatMap((id) => {
      const { parents, unions } = relativesOf(tree, id)
      return [...parents.flatMap(({ people }) => people), ...unions.flatMap(({ partners, children }) => [...partners, ...children])].map((one) => one.id)
    }))
  })

  function compare() {
    const request = ++latest
    const [own, other] = [from(), to()]
    // La liste reste affichée le temps du calcul, sauf si elle parle d'un autre arbre.
    if (own !== last[0] || other !== last[1]) found.value = []
    last = [own, other]
    isComparing.value = own !== undefined && other !== undefined
    if (!own || !other) return
    const read = ({ key, personIds: [a, b], isLikely, score, reasons, gaps }: Duplicate): CopyMatch => {
      const [personId, otherId] = own.personOf.has(a) ? [a, b] : [b, a]
      return { key, personId, otherId, isLikely, score, reasons, gaps, isChosen: chosen().has(personId), isSame: answers.value.get(key) }
    }
    /** Paires tenues pour la même personne, une seule fiche de chaque côté. */
    const same = new Map<string, CopyMatch>()
    const step = () => {
      const pairs = [...linked.value, ...[...same.values()].map(({ personId, otherId }): Pair => [personId, otherId])]
      const taken = new Set(pairs.flat())
      runInSlices(stepMatches(own, other, pairs), () => request === latest, (list) => {
        const open = list.map(read).filter(({ personId, otherId, isChosen, isLikely }) =>
          !settled.value.has(`${personId}-${otherId}`) && (isChosen || (isLikely && around.value.has(personId)))).sort((a, b) => b.score - a.score)
        let hasMore = false
        for (const one of open.toSorted((a, b) => Number(b.isSame ?? false) - Number(a.isSame ?? false))) {
          if (!(one.isSame ?? one.isLikely) || taken.has(one.personId) || taken.has(one.otherId)) continue
          for (const id of [one.personId, one.otherId]) taken.add(id)
          same.set(one.key, { ...one, isSame: true })
          hasMore = true
        }
        // Un père reconnu aide à reconnaître son propre père.
        if (hasMore) return step()
        const rest = open.filter(({ personId, otherId }) => !taken.has(personId) && !taken.has(otherId))
        // Les ressemblances à trancher d'abord. Répondre ne déplace pas la ligne.
        found.value = [...rest, ...same.values()].sort((a, b) => Number(a.isLikely) - Number(b.isLikely) || Number(b.isChosen) - Number(a.isChosen) || b.score - a.score || a.personId - b.personId)
        isComparing.value = false
      })
    }
    step()
  }
  watch([() => from()?.personOf, () => to()?.personOf, linked, settled, chosen, answers], compare, { immediate: true })
  onScopeDispose(() => latest++)

  return {
    found, isComparing,
    /** Ce que l'utilisateur reconnaît. */
    same: computed((): SamePair[] => found.value.flatMap(({ personId, otherId, isSame }) => (isSame ? [{ personId, otherId }] : []))),
    left: computed(() => found.value.filter(({ isSame, isChosen }) => isChosen && isSame === undefined).length),
    /** Personnes choisies qui ont déjà leur fiche dans l'autre arbre. */
    present: computed(() => new Set([...linked.value.map(([id]) => id), ...found.value.flatMap(({ personId, isSame }) => (isSame ? [personId] : []))])),
    answer(key: string, isSame: boolean) {
      found.value = found.value.map((one) => (one.key === key ? { ...one, isSame } : one))
      answers.value = new Map(answers.value).set(key, isSame)
    },
    forget: () => (answers.value = new Map()),
  }
}
