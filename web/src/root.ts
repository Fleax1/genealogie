import { useToast } from '@nuxt/ui/composables'
import type { TreeIndex } from '../../core/compact.ts'
import type { TreeSummary } from '../../core/trees.ts'
import { api } from './api.ts'
import { messageOf, useTrees } from './trees.ts'

/** L'individu racine, avec le prénom seul pour « Revenir à Clara ». */
export function rootOf(tree: TreeIndex, summary: TreeSummary | undefined): { name: string; given: string } | undefined {
  if (!summary?.root) return undefined
  const person = tree.personOf.get(summary.root.id)
  return { name: summary.root.name, given: (!person?.isHidden && person?.given.split(' ')[0]) || summary.root.name }
}

/** Change l'individu racine. Les numéros Sosa, l'ascendance et le filtre suivent aussitôt. */
export function useRoot(treeId: number) {
  const { put } = useTrees()
  const toast = useToast()
  return {
    async chooseRoot({ id }: { id: number }): Promise<boolean> {
      try {
        put(await api.updateTree(treeId, { rootId: id }))
        return true
      } catch (error) {
        toast.add({ title: messageOf(error), color: 'error', icon: 'i-lucide-triangle-alert' })
        return false
      }
    },
  }
}
