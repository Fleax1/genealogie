import { useToast } from '@nuxt/ui/composables'
import type { ActEdit } from '../../../core/edit/act-entry.ts'
import type { CopyInput } from '../../../core/merge/copy-people.ts'
import type { EditableRecord, EventInput, RecordEdit } from '../../../core/edit/edit.ts'
import type { MergeEdit } from '../../../core/merge/merge-people.ts'
import type { Media } from '../../../core/tree/person-details.ts'
import type { Crop, PhotoEdit } from '../../../core/edit/photos.ts'
import { isLead, type Decided, type Proposal, type ProposalContent, type ProposalView } from '../../../core/proposals/proposals.ts'
import type { NewPerson, RelativeEdit } from '../../../core/edit/relatives.ts'
import type { EditAnswer } from '../../../core/tree/trees.ts'
import { api, ApiError } from '../api.ts'
import type { LoadedTree } from './tree-data.ts'
import { errorNotice, undoAction } from '../ui/notices.ts'
import { useTrees } from './trees.ts'

/** Ce que le formulaire modifie. Un événement sans `input`, « n'a pas eu lieu », peut seulement être supprimé. */
export type EditTarget =
  | { kind: 'identity' | 'notes'; record: EditableRecord }
  | { kind: 'event'; record: EditableRecord; at: number; input: EventInput | undefined }
  | { kind: 'new-event'; records: EditableRecord[] }

/** Ce qu'un proche propose : un changement déjà choisi, un nouvel événement, ou une de ses propositions à reprendre. */
export type ContributionTarget =
  | { kind: 'new'; title: string; content: ProposalContent; /** Fiche de la personne, pour dire qui l'adopte. */ record?: EditableRecord }
  | { kind: 'new-event'; personId: number; records: EditableRecord[] }
  | { kind: 'again'; view: ProposalView }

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
      toast.add(errorNotice(error))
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
        actions: [undoAction(() => undo(changeId))],
      }).id
    }
    return answer
  }

  const save = ({ recordId, revision }: EditableRecord, edit: RecordEdit) =>
    send(() => api.editRecord(treeId(), recordId, revision, edit), edit.kind === 'delete-event' ? 'Événement supprimé' : edit.kind === 'prefer-event' ? 'Version préférée changée' : 'Modification enregistrée')
  /** Ajoute, relie, détache ou supprime, à partir de l'arbre affiché. */
  const relate = ({ version }: LoadedTree, edit: RelativeEdit, title: string) => send(() => api.editRelatives(treeId(), version, edit), title)
  /** `version` : l'arbre dont viennent les deux fiches comparées. */
  const merge = (version: string, edit: MergeEdit, title: string) => send(() => api.mergePeople(treeId(), version, edit), title)
  /** Copie depuis `fromId` vers cet arbre. */
  const copyFrom = (fromId: number, input: CopyInput, title: string) => send(() => api.copyPeople(fromId, input), title)
  const saveAct = ({ version }: LoadedTree, edit: ActEdit, images: readonly Blob[], title: string) => send(() => api.saveAct(treeId(), version, edit, images), title)
  const start = (person: NewPerson) => send(() => api.startTree(treeId(), person), 'Arbre commencé')
  const addPhoto = (personId: number, photo: Blob, caption: string) => send(() => api.addPhoto(treeId(), personId, photo, caption), 'Photo ajoutée')
  const choosePortrait = ({ recordId, revision }: EditableRecord, portrait: Blob, imageId: number, crop: Crop) =>
    send(() => api.choosePortrait(treeId(), recordId, revision, portrait, imageId, crop), 'Portrait enregistré')
  const editPhotos = ({ recordId, revision }: EditableRecord, edit: PhotoEdit) =>
    send(() => api.editPhotos(treeId(), recordId, revision, edit), { caption: 'Légende enregistrée', remove: 'Photo retirée', 'no-portrait': 'Portrait retiré' }[edit.kind])
  /** Valide des propositions. Plusieurs font plusieurs changements : ils s'annulent un par un, dans l'historique. Une piste d'énigme n'y est pas : elle se corrige dans son dossier. */
  const accept = (list: readonly Decided[], correction?: Proposal) =>
    send(async () => {
      const answer = await api.acceptProposals(treeId(), list, correction)
      const hasLead = list.some(({ proposal }) => proposal && isLead(proposal.content))
      if (list.length === 1 && !hasLead) return answer
      const description = hasLead ? 'Les pistes se retrouvent et se corrigent dans l’énigme.' : 'Elles s’annulent une par une, dans l’historique.'
      toast.add({ title: list.length === 1 ? 'Ajouté à l’énigme' : `${list.length} propositions validées`, description, icon: 'i-lucide-check', color: 'success' })
      return { ...answer, changeId: null }
    }, 'Proposition validée')
  /** Retire des propositions encore en attente. Faux si ce n'est plus possible : le message le dit. */
  async function withdraw(ids: readonly number[]): Promise<boolean> {
    try {
      put(await api.withdrawProposals(treeId(), ids))
      toast.add({ title: ids.length > 1 ? 'Propositions retirées' : 'Proposition retirée', icon: 'i-lucide-undo-2' })
      return true
    } catch (error) {
      toast.add(errorNotice(error))
      return false
    }
  }
  /** Envoie une proposition, ou en remplace une. L'arbre ne change pas. Une erreur est laissée au formulaire. */
  async function propose(proposal: Proposal, replaces?: number): Promise<void> {
    const { tree, id, title } = await api.propose(treeId(), proposal, replaces)
    put(tree)
    if (notice !== undefined) toast.remove(notice)
    notice = toast.add({
      title: replaces === undefined ? 'Proposition envoyée' : 'Proposition modifiée',
      description: `${title}. Elle entrera dans l’arbre une fois validée.`,
      icon: 'i-lucide-send',
      color: 'success',
      ...(replaces === undefined && { actions: [{ label: 'Retirer', color: 'neutral' as const, variant: 'outline' as const, onClick: () => void withdraw([id]) }] }),
    }).id
  }
  return { accept, propose, withdraw, save, relate, merge, copyFrom, saveAct, start, undo, addPhoto, choosePortrait, editPhotos }
}
