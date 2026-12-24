import { childOf, VOID_POINTER, type GedcomStructure } from '../gedcom/model.ts'

/**
 * Qui adopte. La norme le dit dans l'événement ADOP : la famille adoptive, puis le mari, la femme ou les deux. Les liens de
 * famille ne le disent pas : l'enfant qu'adopte le mari de sa mère entre dans la famille de ce couple.
 */

export const ADOPTERS = ['HUSB', 'WIFE', 'BOTH'] as const
export type Adopters = (typeof ADOPTERS)[number]
export interface AdoptionInput {
  /** Identifiant GEDCOM de la famille adoptive. Vide si elle n'est pas donnée. */
  family: string
  by: Adopters | ''
}

/** Famille où une personne est enfant, pour choisir qui l'adopte. */
export interface Origin {
  /** Identifiant GEDCOM. */
  family: string
  pedigree?: string
  partners: { id: number; side: 'HUSB' | 'WIFE' }[]
}

const familyLink = (event: GedcomStructure) => event.children.find(({ tag, pointer }) => tag === 'FAMC' && pointer !== undefined && pointer !== VOID_POINTER)

export function readAdoption(event: GedcomStructure): AdoptionInput {
  const link = familyLink(event)
  const by = link && childOf(link, 'ADOP')?.payload?.trim().toUpperCase()
  return { family: link?.pointer ?? '', by: ADOPTERS.find((one) => one === by) ?? '' }
}

/** Conjoints d'une famille que désigne `by`, par leur rôle dans la famille. */
export const chosenBy = <T extends { side: 'HUSB' | 'WIFE' }>(partners: readonly T[], by: Adopters | ''): T[] =>
  (by === '' ? [] : partners.filter(({ side }) => by === 'BOTH' || side === by))

/** Personnes qui adoptent, selon l'événement. Vide s'il ne le dit pas. */
export function adoptersIn(event: GedcomStructure, find: (xref: string) => { id: number; structure: GedcomStructure } | undefined): number[] {
  if (event.tag !== 'ADOP') return []
  const { family, by } = readAdoption(event)
  const partners = (find(family)?.structure.children ?? []).flatMap(({ tag, pointer }) => {
    const person = tag === 'HUSB' || tag === 'WIFE' ? find(pointer ?? VOID_POINTER) : undefined
    return person ? [{ id: person.id, side: tag as 'HUSB' | 'WIFE' }] : []
  })
  return chosenBy(partners, by).map(({ id }) => id)
}

export interface AdoptionChoice extends AdoptionInput {
  label: string
}
/** Choix offerts pour « Qui adopte ? » : les parents adoptifs de la fiche, seuls ou ensemble, et ce que l'événement dit déjà. */
export function adoptionChoices(origins: readonly Origin[], known: AdoptionInput | undefined, nameOf: (id: number) => string): AdoptionChoice[] {
  return origins.filter(({ family, pedigree }) => pedigree === 'ADOPTED' || family === known?.family).flatMap(({ family, partners }) => {
    const alone = partners.filter(({ side }) => partners.filter((one) => one.side === side).length === 1)
    const all = partners.map(({ id }) => nameOf(id)).join(' et ')
    return [
      ...alone.map(({ id, side }): AdoptionChoice => ({ family, by: side, label: nameOf(id) })),
      ...(partners.length > 1 ? [{ family, by: 'BOTH' as const, label: all }] : []),
      ...(family === known?.family && known.by === '' ? [{ family, by: '' as const, label: all ? `Famille de ${all}, sans précision` : 'Famille sans parent connu' }] : []),
    ]
  })
}
