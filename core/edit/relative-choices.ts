import { childrenOf } from '../tree/birth-order.ts'
import type { CompactFamily, TreeIndex } from '../tree/compact.ts'
import { displayName, ofPerson, UNNAMED } from '../text/names.ts'
import type { DatedPlace, NewPerson, PedigreeChoice, RelativeEdit, Who } from './relatives.ts'

/** Ce que propose le formulaire d'ajout d'un proche : la famille à compléter, les champs déjà remplis, la demande à envoyer. */

export interface RelativeTarget {
  kind: 'parent' | 'partner' | 'child' | 'sibling'
  of: number
  /** Famille déjà désignée par la carte touchée, null si elle est à créer. Absent : elle se choisit. */
  familyId?: number | null
  /** « Père » ou « Mère » pour un parent. */
  sex?: 'M' | 'F'
}

export interface FamilyChoice {
  /** null : une nouvelle famille. */
  familyId: number | null
  label: string
}
export interface FamilyChoices {
  choices: FamilyChoice[]
  /** Absent quand plusieurs réponses se valent : une union prise au hasard donnerait un mauvais parent. */
  initial?: number | null
}

const NO_OTHER_PARENT = 'Sans autre parent connu'

export function familyChoices(tree: TreeIndex, { kind, of, familyId, sex }: RelativeTarget): FamilyChoices {
  if (familyId !== undefined) return { choices: [{ familyId, label: '' }], initial: familyId }
  const nameOf = (id: number) => displayName(tree.personOf.get(id))
  const list = (ids: readonly number[]) => ids.map(nameOf).join(' et ')
  const own = (kind === 'parent' || kind === 'sibling' ? tree.parentFamilies : tree.unions).get(of) ?? []

  if (kind === 'sibling') {
    const choices = own.map(({ id, partners }) => ({ familyId: id, label: partners.length > 0 ? list(partners) : 'Parents encore inconnus' }))
    return choices.length > 0 ? { choices, initial: choices[0]!.familyId } : { choices: [{ familyId: null, label: 'Parents encore inconnus' }], initial: null }
  }

  if (kind === 'child') {
    const choices = own.map((family): FamilyChoice => {
      const others = family.partners.filter((id) => id !== of)
      return { familyId: family.id, label: others.length > 0 ? `Avec ${list(others)}` : NO_OTHER_PARENT }
    })
    if (own.every(({ partners }) => partners.length > 1)) choices.push({ familyId: null, label: NO_OTHER_PARENT })
    const couples = own.filter(({ partners }) => partners.length > 1)
    const [first] = couples.length > 0 ? couples : own
    return couples.length > 1 ? { choices } : { choices, initial: first?.id ?? null }
  }

  // Un parent ou un conjoint : une famille où il reste une place, ou une nouvelle.
  const open = own.filter(({ partners }) => partners.length < 2)
  const labelOf = (family: CompactFamily) => {
    if (kind === 'partner') return family.children.length > 0 ? `Autre parent de ${list(childrenOf(tree, family))}` : 'Union sans conjoint connu'
    return family.partners.length > 0 ? `En couple avec ${list(family.partners)}` : 'Parents encore inconnus'
  }
  const fits = ({ partners }: CompactFamily) => sex === undefined || partners.every((id) => tree.personOf.get(id)?.sex !== sex)
  return {
    choices: [
      ...open.map((family) => ({ familyId: family.id, label: labelOf(family) })),
      { familyId: null, label: kind === 'partner' ? 'Nouvelle union' : own.length > 0 ? 'D’autres parents, à part' : 'Nouveaux parents' },
    ],
    initial: open.find(fits)?.id ?? null,
  }
}

/** Des seconds parents : l'une des deux filiations est à vérifier, sauf adoption. */
export const initialPedigree = (tree: TreeIndex, { kind, of }: RelativeTarget, familyId: number | null | undefined): PedigreeChoice =>
  kind === 'parent' && familyId === null && tree.parentFamilies.has(of) ? 'uncertain' : 'birth'

/** La nature de la filiation se demande quand un lien d'enfant à parents est créé. */
export const asksPedigree = ({ kind }: RelativeTarget, familyId: number | null | undefined): boolean =>
  kind === 'child' || kind === 'sibling' || (kind === 'parent' && familyId === null)

export const blankPerson = (): NewPerson =>
  ({ given: '', surname: '', sex: '', birth: { date: '', place: '' }, isDead: false, death: { date: '', place: '' } })

/** Fiche déjà remplie avec ce qui se devine : le nom du père passe aux enfants, le sexe suit le rôle. */
export function suggestPerson(tree: TreeIndex, { kind, of, sex }: RelativeTarget, familyId: number | null | undefined): NewPerson {
  const person = tree.personOf.get(of)
  const surnameOf = (id: number | undefined) => tree.personOf.get(id ?? 0)?.surname ?? ''
  if (kind === 'parent') return { ...blankPerson(), sex: sex ?? '', surname: sex === 'M' ? surnameOf(of) : '' }
  if (kind === 'sibling') return { ...blankPerson(), surname: surnameOf(of) }
  if (kind === 'partner') return { ...blankPerson(), sex: person?.sex === 'M' ? 'F' : person?.sex === 'F' ? 'M' : '' }
  const partners = (tree.unions.get(of) ?? []).find(({ id }) => id === familyId)?.partners ?? [of]
  const father = partners.find((id) => tree.personOf.get(id)?.sex === 'M')
  return { ...blankPerson(), surname: surnameOf(father ?? of) }
}

export function relativeTitle(tree: TreeIndex, { kind, of, sex }: RelativeTarget): string {
  const name = displayName(tree.personOf.get(of))
  const to = `à ${name === UNNAMED ? 'une personne sans nom' : name}`
  if (kind === 'parent') return `Ajouter ${sex === 'M' ? 'le père' : sex === 'F' ? 'la mère' : 'un parent'} ${ofPerson(name)}`
  return `Ajouter ${kind === 'partner' ? 'un conjoint' : kind === 'child' ? 'un enfant' : 'un frère ou une sœur'} ${to}`
}

export interface RelativeAnswers {
  familyId: number | null
  who: Who
  pedigree: PedigreeChoice
  marriage: DatedPlace
  /** Pour un parent déjà dans l'arbre et une nouvelle famille : son union que l'enfant rejoint. */
  union?: number | null | undefined
}

export function relativeEdit({ kind, of }: RelativeTarget, { familyId, who, pedigree, marriage, union }: RelativeAnswers): RelativeEdit {
  if (kind === 'partner') return { kind, of, familyId, who, marriage }
  // Même lien, écrit depuis le parent : l'enfant entre dans une union qui existe déjà.
  if (kind === 'parent' && familyId === null && 'id' in who && union != null) return { kind: 'child', of: who.id, familyId: union, who: { id: of }, pedigree }
  return { kind, of, familyId, who, pedigree }
}
