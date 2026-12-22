import { useToast } from '@nuxt/ui/composables'
import type { EditableRecord, EventInput, RecordEdit } from '../../core/edit.ts'
import type { NewPerson, RelativeEdit } from '../../core/relatives.ts'
import type { EditAnswer } from '../../core/trees.ts'
import { api, ApiError } from './api.ts'
import type { LoadedTree } from './tree-data.ts'
import { messageOf, useTrees } from './trees.ts'

/** Ce que le formulaire modifie. Un événement sans `input`, « n'a pas eu lieu », peut seulement être supprimé. */
export type EditTarget =
  | { kind: 'identity' | 'notes'; record: EditableRecord }
  | { kind: 'event'; record: EditableRecord; at: number; input: EventInput | undefined }
  | { kind: 'new-event'; records: EditableRecord[] }

/** Message du dernier changement. Le suivant le remplace : une série d'ajouts ne recouvre pas la fiche. */
let notice: string | number | undefined

export function useEditing(treeId: () => number) {
  const { put, refresh } = useTrees()
  const toast = useToast()

  async function undo(changeId: number): Promise<boolean> {
    try {
      put((await api.undoChange(treeId(), changeId)).tree)
      toast.add({ title: 'Changement annulé', icon: 'i-lucide-undo-2' })
      return true
    } catch (error) {
      toast.add({ title: messageOf(error), color: 'error', icon: 'i-lucide-triangle-alert' })
      return false
    }
  }

  /** Enregistre et propose d'annuler. Une erreur est laissée au formulaire, qui reste ouvert. */
  async function send(request: () => Promise<EditAnswer>, title: string): Promise<EditAnswer> {
    let answer: EditAnswer
    try {
      answer = await request()
    } catch (error) {
      // La fiche ou l'arbre a changé ailleurs : la version à jour arrive derrière le formulaire.
      if (error instanceof ApiError && error.status === 409) await refresh()
      throw error
    }
    const { tree, changeId } = answer
    put(tree)
    if (changeId !== null) {
      if (notice !== undefined) toast.remove(notice)
      notice = toast.add({
        title,
        icon: 'i-lucide-check',
        color: 'success',
        actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void undo(changeId) }],
      }).id
    }
    return answer
  }

  const save = ({ recordId, revision }: EditableRecord, edit: RecordEdit) =>
    send(() => api.editRecord(treeId(), recordId, revision, edit), edit.kind === 'delete-event' ? 'Événement supprimé' : 'Modification enregistrée')
  /** Ajoute, relie, détache ou supprime, à partir de l'arbre affiché. */
  const relate = ({ version }: LoadedTree, edit: RelativeEdit, title: string) => send(() => api.editRelatives(treeId(), version, edit), title)
  const start = (person: NewPerson) => send(() => api.startTree(treeId(), person), 'Arbre commencé')
  return { save, relate, start, undo }
}
