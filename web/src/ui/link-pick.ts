import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { isDraftId } from '../../../core/tree/drafts.ts'

/** Choix de deux personnes dans un arbre dessiné, pour voir leur lien de parenté. */
export function useLinkPick(treeId: number) {
  const router = useRouter()
  const first = ref<number>()
  return {
    first,
    /** Vrai quand la carte touchée a servi à ce choix. Une personne seulement proposée ne se choisit pas. */
    take(id: number | undefined): boolean {
      if (first.value === undefined) return false
      if (id !== undefined && id !== first.value && !isDraftId(id)) void router.push({ name: 'link', params: { treeId, personId: first.value, otherId: id } })
      return true
    },
  }
}
