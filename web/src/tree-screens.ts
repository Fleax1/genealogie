import { computed, watch } from 'vue'
import { useRoute, type RouteLocationRaw } from 'vue-router'
import { hasChildren } from '../../core/compact.ts'
import { canModify, isOwner, seesActs, seesProposals } from '../../core/sharing.ts'
import { useTreeData } from './tree-data.ts'
import { useTrees } from './trees.ts'

/** Dernière personne au centre de la vue famille et de la descendance, par arbre : l'onglet y revient. */
const lastCenters = { family: new Map<number, string>(), descent: new Map<number, string>() }
/** Dernier dessin choisi pour l'ascendance, par arbre : arbre ou roue. */
const lastAscents = new Map<number, 'ascent' | 'wheel'>()

export interface Screen {
  label: string
  icon: string
  to: RouteLocationRaw
  isActive: boolean
  /** Ce qui y attend une décision. */
  count?: number
}
export interface ScreenGroup {
  label: string
  screens: Screen[]
}

/** Tous les écrans d'un arbre, rangés une seule fois pour l'ordinateur et le téléphone. Un écran que l'utilisateur ne peut pas ouvrir n'y est pas. */
export function useTreeScreens(treeId: () => number) {
  const route = useRoute()
  const { trees } = useTrees()
  const { tree } = useTreeData(treeId)
  const access = computed(() => trees.value.find(({ id }) => id === treeId())?.access)
  const waiting = computed(() => (access.value && seesProposals(access.value) ? trees.value.find(({ id }) => id === treeId())!.proposals : 0))

  watch(() => route.fullPath, () => {
    const { name, params } = route
    if ((name === 'family' || name === 'descent') && params.personId) lastCenters[name].set(treeId(), String(params.personId))
    if (name === 'ascent' || name === 'wheel') lastAscents.set(treeId(), name)
  }, { immediate: true })

  /** « also » : les autres pages rangées sous le même écran. */
  const screen = (label: string, icon: string, name: string, also: string[] = [], params: Record<string, string> = {}): Screen => ({
    label, icon, to: { name, params: { treeId: treeId(), ...params } }, isActive: [name, ...also].includes(String(route.name)),
  })

  /** Les écrans de tous les jours. */
  const main = computed(() => {
    // Depuis une fiche, la vue famille s'ouvre sur cette personne.
    const personId = String(route.params.personId ?? '') || lastCenters.family.get(treeId())
    return [
      screen('Accueil', 'i-lucide-house', 'tree'),
      screen('Famille', 'i-lucide-network', 'family', [], personId ? { personId } : {}),
      screen('Ascendance', 'i-lucide-git-fork', lastAscents.get(treeId()) ?? 'ascent', ['ascent', 'wheel']),
      screen('Personnes', 'i-lucide-users-round', 'people', ['person', 'copy']),
    ]
  })
  const more = computed(() => {
    // La descendance s'ouvre aussi sur la personne de la fiche, si elle a des enfants.
    const own = String(route.params.personId ?? '')
    const personId = own && tree.value && hasChildren(tree.value, Number(own)) ? own : lastCenters.descent.get(treeId())
    return [
      screen('Descendance', 'i-lucide-list-tree', 'descent', [], personId ? { personId } : {}),
      screen('Carte', 'i-lucide-map', 'map'),
      screen('Statistiques', 'i-lucide-chart-column', 'statistics'),
    ]
  })
  /** Un second arbre à soi, à comparer avec celui-ci. */
  const hasOthers = computed(() => trees.value.some((one) => one.id !== treeId() && isOwner(one.access) && (one.import?.individuals ?? 0) > 0))
  /** Les écrans pour enquêter. */
  const groups = computed((): ScreenGroup[] => {
    const rights = access.value
    if (!rights) return []
    const owns = isOwner(rights)
    return [
      {
        label: 'À compléter',
        screens: [
          ...(seesProposals(rights) ? [{ ...screen('Propositions', 'i-lucide-list-checks', 'proposals'), count: waiting.value }] : []),
          screen('Lacunes', 'i-lucide-clipboard-list', 'missing'),
          ...(canModify(rights) ? [screen('Incohérences', 'i-lucide-scan-search', 'checks'), screen('Doublons', 'i-lucide-merge', 'duplicates', ['merge'])] : []),
          ...(owns && hasOthers.value ? [screen('Autres arbres', 'i-lucide-link-2', 'same-person')] : []),
        ],
      },
      {
        label: 'Chercher',
        screens: [
          screen('Prochains actes', 'i-lucide-compass', 'research'),
          screen('Actes manquants', 'i-lucide-file-search', 'missing-acts'),
          ...(owns
            ? [
                { ...screen('Chercher en ligne', 'i-lucide-globe', 'roadmap'), to: { name: 'roadmap', query: { depuis: treeId() } } },
                screen('Énigmes', 'i-lucide-puzzle', 'cases', ['case']),
                screen('Journal', 'i-lucide-notebook-pen', 'journal'),
              ]
            : []),
          ...(seesActs(rights) ? [screen('Actes et sources', 'i-lucide-book-open-text', 'acts', ['act', 'act-entry'])] : []),
        ],
      },
    ]
  })
  return { main, more, groups, waiting }
}
