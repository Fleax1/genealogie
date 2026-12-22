import { useToast } from '@nuxt/ui/composables'
import type { EditableRecord, EventInput, RecordEdit } from '../../core/edit.ts'
import type { EditAnswer } from '../../core/trees.ts'
import { api, ApiError } from './api.ts'
import { messageOf, useTrees } from './trees.ts'

/** Ce que le formulaire modifie. Un événement sans `input`, « n'a pas eu lieu », peut seulement être supprimé. */
export type EditTarget =
  | { kind: 'identity' | 'notes'; record: EditableRecord }
  | { kind: 'event'; record: EditableRecord; at: number; input: EventInput | undefined }
  | { kind: 'new-event'; records: EditableRecord[] }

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
  async function save({ recordId, revision }: EditableRecord, edit: RecordEdit): Promise<void> {
    let answer: EditAnswer
    try {
      answer = await api.editRecord(treeId(), recordId, revision, edit)
    } catch (error) {
      // La fiche a changé ailleurs : la version à jour arrive derrière le formulaire.
      if (error instanceof ApiError && error.status === 409) await refresh()
      throw error
    }
    const { tree, changeId } = answer
    put(tree)
    if (changeId === null) return
    toast.add({
      title: edit.kind === 'delete-event' ? 'Événement supprimé' : 'Modification enregistrée',
      icon: 'i-lucide-check',
      color: 'success',
      actions: [{ label: 'Annuler', color: 'neutral', variant: 'outline', onClick: () => void undo(changeId) }],
    })
  }
  return { save, undo }
}
