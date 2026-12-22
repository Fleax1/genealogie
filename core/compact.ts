import type { ImportSummary } from './trees.ts'

/** Version légère d'un arbre, envoyée entière au navigateur. Les champs vides sont absents. */
export interface CompactTree {
  /** Date de l'import décrit. */
  importedAt: ImportSummary['importedAt']
  /** Dans l'ordre du fichier. */
  people: CompactPerson[]
  families: CompactFamily[]
}

export interface CompactPerson {
  id: number
  given: string
  surname: string
  sex?: string
  /** Années de naissance et de décès, prêtes à afficher. */
  life?: string
  /** Autres noms, pour la recherche. */
  otherNames?: string[]
}

export interface CompactFamily {
  id: number
  /** Dans l'ordre du fichier, un époux HUSB en premier. */
  partners: number[]
  children: number[]
  /** Type de filiation donné par le fichier, par enfant. */
  pedigrees?: Record<number, string>
  /** Année du mariage, prête à afficher. */
  married?: string
}

export interface TreeIndex {
  importedAt: number
  people: readonly CompactPerson[]
  personOf: ReadonlyMap<number, CompactPerson>
  /** Familles où la personne est enfant. */
  parentFamilies: ReadonlyMap<number, readonly CompactFamily[]>
  /** Familles où la personne est conjoint. */
  unions: ReadonlyMap<number, readonly CompactFamily[]>
}

export function indexTree({ importedAt, people, families }: CompactTree): TreeIndex {
  const parentFamilies = new Map<number, CompactFamily[]>()
  const unions = new Map<number, CompactFamily[]>()
  const add = (map: Map<number, CompactFamily[]>, id: number, family: CompactFamily) => {
    const list = map.get(id)
    if (list) list.push(family)
    else map.set(id, [family])
  }
  for (const family of families) {
    for (const id of family.partners) add(unions, id, family)
    for (const id of family.children) add(parentFamilies, id, family)
  }
  return { importedAt, people, personOf: new Map(people.map((person) => [person.id, person])), parentFamilies, unions }
}

export interface Relatives {
  /** Une entrée par famille d'origine : naissance, adoption… */
  parents: { familyId: number; people: CompactPerson[]; pedigree?: string }[]
  unions: { familyId: number; partners: CompactPerson[]; children: CompactPerson[]; married?: string }[]
  siblings: CompactPerson[]
  /** Enfants d'une autre union de l'un des parents. */
  halfSiblings: CompactPerson[]
}

/** Proches d'une personne. Une filiation en boucle ne pose pas de problème : un seul niveau est lu. */
export function relativesOf({ personOf, parentFamilies, unions }: TreeIndex, id: number): Relatives {
  const peopleOf = (ids: Iterable<number>) => [...ids].flatMap((one) => personOf.get(one) ?? [])
  const families = parentFamilies.get(id) ?? []
  const siblings = new Set(families.flatMap(({ children }) => children))
  siblings.delete(id)
  const halfSiblings = new Set(
    families.flatMap(({ partners }) => partners.flatMap((parent) => (unions.get(parent) ?? []).flatMap(({ children }) => children))),
  )
  for (const one of [id, ...siblings]) halfSiblings.delete(one)
  return {
    parents: families.map((family) => {
      const pedigree = family.pedigrees?.[id]
      return { familyId: family.id, people: peopleOf(family.partners), ...(pedigree && { pedigree }) }
    }),
    unions: (unions.get(id) ?? []).map((family) => ({
      familyId: family.id,
      partners: peopleOf(family.partners.filter((one) => one !== id)),
      children: peopleOf(family.children),
      ...(family.married && { married: family.married }),
    })),
    siblings: peopleOf(siblings),
    halfSiblings: peopleOf(halfSiblings),
  }
}
