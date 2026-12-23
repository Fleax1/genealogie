import { useToast } from '@nuxt/ui/composables'
import type { ActEdit } from '../../core/act-entry.ts'
import type { EditableRecord, EventInput, RecordEdit } from '../../core/edit.ts'
import type { Media } from '../../core/person-details.ts'
import type { Crop, PhotoEdit } from '../../core/photos.ts'
import type { Proposal } from '../../core/proposals.ts'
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

/** Image à cadrer pour en faire le portrait d'une personne. */
export interface PortraitTarget {
  record: EditableRecord
  image: Media
  /** Cadrage déjà choisi sur cette image. */
  crop?: Crop | undefined
}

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
    send(() => api.editRecord(treeId(), recordId, revision, edit), edit.kind === 'delete-event' ? 'Événement supprimé' : edit.kind === 'prefer-event' ? 'Version préférée changée' : 'Modification enregistrée')
  /** Ajoute, relie, détache ou supprime, à partir de l'arbre affiché. */
  const relate = ({ version }: LoadedTree, edit: RelativeEdit, title: string) => send(() => api.editRelatives(treeId(), version, edit), title)
  const saveAct = ({ version }: LoadedTree, edit: ActEdit, images: readonly Blob[], title: string) => send(() => api.saveAct(treeId(), version, edit, images), title)
  const start = (person: NewPerson) => send(() => api.startTree(treeId(), person), 'Arbre commencé')
  const addPhoto = (personId: number, photo: Blob, caption: string) => send(() => api.addPhoto(treeId(), personId, photo, caption), 'Photo ajoutée')
  const choosePortrait = ({ recordId, revision }: EditableRecord, portrait: Blob, imageId: number, crop: Crop) =>
    send(() => api.choosePortrait(treeId(), recordId, revision, portrait, imageId, crop), 'Portrait enregistré')
  const editPhotos = ({ recordId, revision }: EditableRecord, edit: PhotoEdit) =>
    send(() => api.editPhotos(treeId(), recordId, revision, edit), { caption: 'Légende enregistrée', remove: 'Photo retirée', 'no-portrait': 'Portrait retiré' }[edit.kind])
  /** Valide des propositions de Claude. Plusieurs font plusieurs changements : ils s'annulent un par un, dans l'historique. */
  const accept = (list: readonly { id: number; revision: string }[], correction?: Proposal) =>
    send(async () => {
      const answer = await api.acceptProposals(treeId(), list, correction)
      if (list.length === 1) return answer
      toast.add({ title: `${list.length} propositions validées`, description: 'Elles s’annulent une par une, dans l’historique.', icon: 'i-lucide-check', color: 'success' })
      return { ...answer, changeId: null }
    }, 'Proposition validée')
  return { accept, save, relate, saveAct, start, undo, addPhoto, choosePortrait, editPhotos }
}
