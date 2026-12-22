import { ref } from 'vue'
import { useRouter } from 'vue-router'

/** Choix de deux personnes dans un arbre dessiné, pour voir leur lien de parenté. */
export function useLinkPick(treeId: number) {
  const router = useRouter()
  const first = ref<number>()
  return {
    first,
    /** Vrai quand la carte touchée a servi à ce choix. */
    take(id: number | undefined): boolean {
      if (first.value === undefined) return false
      if (id !== undefined && id !== first.value) void router.push({ name: 'link', params: { treeId, personId: first.value, otherId: id } })
      return true
    },
  }
}
