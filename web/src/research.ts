import { useToast } from '@nuxt/ui/composables'
import { computed } from 'vue'
import { researchFront, type NextAct, type ParentField, type ResearchFront } from '../../core/research.ts'
import { useAncestorFilter } from './ancestor-filter.ts'
import { useJournal } from './journal.ts'
import { today, useMissing } from './missing.ts'

export const wantedText = (wanted: readonly ParentField[]) => (wanted.length > 1 ? 'Parents inconnus' : wanted[0] === 'father' ? 'Père inconnu' : 'Mère inconnue')

/** Saisie de cet acte, déjà réglée sur la bonne sorte et les bonnes personnes. */
export const entryOf = (treeId: number, personId: number, act?: Pick<NextAct, 'tag' | 'partnerId'>) => ({
  name: 'act-entry', params: { treeId }, query: { personne: personId, ...(act && { sorte: act.tag }), ...(act?.partnerId !== undefined && { conjoint: act.partnerId }) },
})

let lastToast: string | number | undefined

/** Ancêtres dont un parent manque, et l'acte à chercher. Suit les réglages du filtre « Ancêtres directs » quand il est allumé. */
export function useResearch(treeId: () => number) {
  const { tree, statusesOf, periodsOf, mark } = useMissing(treeId)
  const { ancestors, isOn, settings } = useAncestorFilter(treeId)
  const { check, isPending } = useJournal(treeId)
  const toast = useToast()

  /** Écarte un ancêtre, ou le remet dans la liste : ses parents sont ignorés, comme depuis l'onglet « Lacunes ». */
  async function setDropped(id: number, fields: readonly ParentField[], isDropped: boolean): Promise<void> {
    for (const field of fields) if (!(await mark([id], field, isDropped))) return
    if (lastToast !== undefined) toast.remove(lastToast)
    lastToast = toast.add({
      title: isDropped ? 'Ancêtre écarté des recherches' : 'Ancêtre de nouveau à chercher', color: 'success', icon: 'i-lucide-check', duration: 10_000,
      actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void setDropped(id, fields, !isDropped) }],
    }).id
  }

  return {
    tree,
    front: computed((): ResearchFront | undefined =>
      tree.value && ancestors.value && statusesOf.value && periodsOf.value && !isPending.value
        ? researchFront({ tree: tree.value, ancestors: ancestors.value, statusesOf: statusesOf.value, periodsOf: periodsOf.value, today: today(), checkJournal: check.value }, isOn.value ? settings.value : {})
        : undefined),
    setDropped,
  }
}
