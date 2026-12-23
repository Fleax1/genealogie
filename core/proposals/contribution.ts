import type { TreeIndex } from '../tree/compact.ts'
import { refOf } from '../tree/drafts.ts'
import type { EventInput } from '../edit/edit.ts'
import type { ProposalContent, Relation } from './proposals.ts'
import { familyChoices, type FamilyChoices, type RelativeAnswers, type RelativeTarget } from '../edit/relative-choices.ts'
import { pedigreeChoice } from '../edit/relatives.ts'

/**
 * Ce qu'un proche propose depuis les mêmes formulaires qu'une saisie. L'arbre donné est celui qu'il a sous les yeux, ses
 * propres brouillons compris : il peut donc proposer le père de quelqu'un qu'il vient de proposer.
 */

/** Familles offertes. Une proposition ne désigne une famille que par ses membres : celles qui n'en ont pas d'autre ne se choisissent pas. */
export function contributionFamilies(tree: TreeIndex, target: RelativeTarget): FamilyChoices {
  const found = familyChoices(tree, target)
  if (target.kind === 'child') return found
  const own = found.choices.filter(({ familyId }) => (target.kind === 'partner'
    ? familyId === null || target.familyId !== undefined || (tree.unions.get(target.of) ?? []).some(({ id, children }) => id === familyId && children.length > 0)
    : familyId === found.initial))
  return { choices: own, initial: own.find(({ familyId }) => familyId === found.initial)?.familyId ?? null }
}

export function contributedRelative(tree: TreeIndex, { kind, of }: RelativeTarget, { familyId, who, pedigree, marriage, union }: RelativeAnswers): ProposalContent {
  const unionsOf = (id: number) => tree.unions.get(id) ?? []
  const mateIn = (id: number, chosen: number | null) => {
    const mate = unionsOf(id).find((family) => family.id === chosen)?.partners.find((one) => one !== id)
    return mate === undefined ? null : refOf(mate)
  }
  const childOf = (parent: number, chosen: number | null): Relation => {
    const mate = mateIn(parent, chosen)
    const isAlone = mate === null && unionsOf(parent).some(({ partners }) => partners.length > 1)
    return { kind: 'child', of: refOf(parent), with: mate, pedigree, marriage, ...(isAlone && { isAlone }) }
  }
  const link = (person: number, relation: Relation): ProposalContent => ({ kind: 'link', person: refOf(person), relation })
  const add = (relation: Relation): ProposalContent => ('id' in who ? link(who.id, relation) : { kind: 'person', person: who.person, relation })

  if (kind === 'child') return add(childOf(of, familyId))
  if (kind === 'partner') {
    const child = unionsOf(of).find(({ id }) => id === familyId)?.children[0]
    return add({ kind, of: refOf(of), with: child === undefined ? null : refOf(child), pedigree, marriage })
  }
  // Même lien, écrit depuis le parent : l'enfant entre dans une union qui existe déjà.
  if (kind === 'parent' && familyId === null && 'id' in who && union != null) return link(of, childOf(who.id, union))
  const known = kind === 'parent' ? tree.parentFamilies.get(of)?.find(({ id }) => id === familyId) : undefined
  return add({ kind, of: refOf(of), with: null, pedigree: known ? (pedigreeChoice(known.pedigrees?.[of]) ?? 'birth') : pedigree, marriage })
}

/** `recordId` : la fiche de la personne, ou celle de son union. `target` : l'événement à corriger. */
export function contributedEvent(tree: TreeIndex, personId: number, recordId: number, target: EventInput | null, event: EventInput): ProposalContent {
  const isUnion = recordId !== personId
  const mate = isUnion ? tree.unions.get(personId)?.find(({ id }) => id === recordId)?.partners.find((id) => id !== personId) : undefined
  return { kind: 'event', person: refOf(personId), isUnion, spouse: mate === undefined ? null : refOf(mate), target, event }
}
