import { computed, shallowReactive } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'
import type { Ancestors } from '../../../core/tree/ancestors.ts'
import { emptyActFilter, filterActs, type ActFilter } from '../../../core/research/missing-acts.ts'
import { PERIOD_FIELDS } from '../../../core/tree/periods.ts'
import { buildRoadmap, type RoadmapRow } from '../../../core/research/roadmap.ts'
import { isOwner } from '../../../core/sharing/sharing.ts'
import type { LoadedTree } from './tree-data.ts'
import { useTrees } from './trees.ts'

export interface RoadmapFilter extends Pick<ActFilter, 'text' | 'field'> {
  /** Seulement les ancêtres directs de la racine de chaque arbre. */
  isDirect?: true
}
/** Ce qu'un arbre apporte à la liste. RoadmapTree.vue le prépare. */
export interface TreeErrands {
  tree: LoadedTree
  ancestors: Ancestors | undefined
  rows: RoadmapRow[]
}

export const FIELD_CHOICES = [{ value: 'all', label: 'Tous les actes' }, { value: 'birth', label: 'Naissances, baptêmes' }, { value: 'marriage', label: 'Mariages' }, { value: 'death', label: 'Décès, sépultures' }]

/** Actes à chercher en ligne, dans tous ses arbres. Les choix sont dans l'adresse : ils survivent à un aller-retour. */
export function useRoadmap() {
  const route = useRoute()
  const router = useRouter()
  const { trees } = useTrees()
  /** Le journal est privé : seulement les arbres dont on est propriétaire. */
  const mine = computed(() => trees.value.filter((tree) => isOwner(tree.access) && tree.import))

  const filter = computed((): RoadmapFilter => ({
    text: String(route.query.q ?? ''), field: PERIOD_FIELDS.find((one) => one === route.query.sorte) ?? 'all', ...(route.query.directs === '1' && { isDirect: true as const }),
  }))
  /** Sans choix, tous les arbres sauf ceux archivés. */
  const chosen = computed(() => {
    const asked = String(route.query.arbres ?? '').split(',').map(Number)
    const kept = mine.value.filter(({ id }) => asked.includes(id))
    if (kept.length > 0) return kept
    const current = mine.value.filter(({ status }) => status !== 'archived')
    return current.length > 0 ? current : mine.value
  })
  const change = (query: LocationQueryRaw) => {
    const next = { ...route.query, ...query }
    return router.replace({ query: Object.fromEntries(Object.entries(next).filter(([, value]) => value)) })
  }

  const errands = shallowReactive(new Map<number, TreeErrands>())
  const rows = computed(() => chosen.value.flatMap(({ id }) => {
    const own = errands.get(id)
    if (!own) return []
    const { text, field, isDirect } = filter.value
    const kept = isDirect ? own.rows.filter(({ personIds }) => personIds.some((person) => own.ancestors?.numbers.has(person))) : own.rows
    return filterActs(kept, own.tree, { ...emptyActFilter(), text, field })
  }))
  return {
    mine, chosen, filter, change, errands, rows,
    stops: computed(() => buildRoadmap(rows.value)),
    /** Tous les arbres choisis sont lus. */
    isReady: computed(() => chosen.value.length > 0 && chosen.value.every(({ id }) => errands.has(id))),
    /** Arbre d'où l'on vient, pour garder ses onglets. */
    from: computed(() => mine.value.find(({ id }) => id === Number(route.query.depuis))?.id),
  }
}
