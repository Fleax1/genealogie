import { useToast } from '@nuxt/ui/composables'
import { api } from './api.ts'
import { messageOf, useTrees } from './trees.ts'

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
