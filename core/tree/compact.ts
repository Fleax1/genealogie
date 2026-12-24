import { childrenOf } from './birth-order.ts'
import { NOT_BY_BLOOD } from '../gedcom/family-links.ts'
import type { DateClash } from '../research/checks.ts'
import type { PlaceMark } from '../places/gazetteer.ts'
import type { MissingField } from '../research/missing.ts'
import type { ImportSummary } from './trees.ts'

/** Version légère d'un arbre, envoyée entière au navigateur. Les champs vides sont absents. */
export interface CompactTree {
  /** Date de l'import décrit. */
  importedAt: ImportSummary['importedAt']
  /** Dans l'ordre du fichier. */
  people: CompactPerson[]
  families: CompactFamily[]
  /** Lieux nettoyés, chacun une fois. Les événements citent leur rang. */
  places?: string[]
  /** Positions données par le fichier ou choisies à la main, par rang de lieu. Les autres se déduisent du texte : core/places/gazetteer.ts. */
  positions?: PlaceMarks
  /** Informations ignorées à la main, par personne. */
  marks?: Marks
}

export type PlaceMarks = Readonly<Record<number, PlaceMark>>

export type Marks = Readonly<Record<number, readonly MissingField[]>>

/** Naissance, mariage ou décès dont le fichier affirme qu'il a eu lieu. core/research/missing.ts dit s'il est complet. */
export interface CompactEvent {
  /** Événement accepté à la place, d'où vient la date : baptême, inhumation… */
  tag?: string
  /** Texte GEDCOM. */
  date?: string
  /** Date en toutes lettres, quand le fichier ne donne que cela. */
  phrase?: string
  place?: number
  /** Une source ou une image est citée. */
  hasProof?: true
}

export interface CompactJob {
  text: string
  date?: string
  place?: number
}

/** Fait daté qui montre la personne en vie : recensement, résidence, ou acte où elle est témoin. Voir core/tree/life-signs.ts. */
export interface CompactSign {
  /** Événement. */
  tag: string
  date: string
  /** Absent pour l'acte d'un autre. */
  place?: number
  /** Rôle tenu dans l'événement d'un autre. */
  role?: string
  /** Personne ou famille dont c'est l'événement, si ce n'est pas le sien. */
  of?: number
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
  birth?: CompactEvent
  death?: CompactEvent
  job?: string
  /** Tous les métiers du fichier, si `job` ne suffit pas : plusieurs, datés ou situés. */
  jobs?: CompactJob[]
  /** Pour la période probable. */
  signs?: CompactSign[]
  /** Actes qui la disent déjà décédée. */
  deathSigns?: CompactSign[]
  /** Dates du fichier qui ne s'accordent pas, sur sa naissance ou son décès. Voir core/research/checks.ts. */
  clashes?: { birth?: DateClash; death?: DateClash }
  /** Adresse de son portrait. Elle change avec lui. */
  portrait?: string
  /** Le fichier dit que cette personne ne s'est jamais mariée. */
  isNeverMarried?: true
  /** Personne vivante que l'utilisateur n'a pas le droit de voir : seule sa place dans l'arbre est envoyée. */
  isHidden?: true
}

export interface CompactFamily {
  id: number
  /** Dans l'ordre du fichier, un époux HUSB en premier. */
  partners: number[]
  children: number[]
  /** Type de filiation donné par le fichier, par enfant. */
  pedigrees?: Record<number, string>
  /** Qui adopte, par enfant, si l'événement d'adoption le dit. Se lit avec `adoptersOf`. */
  adopters?: Record<number, number[]>
  /** Année du mariage, prête à afficher. */
  married?: string
  marriage?: CompactEvent
  /** Deux dates du fichier qui ne s'accordent pas, sur le mariage. */
  clash?: DateClash
  /** Le fichier dit que ce couple ne s'est pas marié. */
  isUnmarried?: true
}

export interface TreeIndex {
  importedAt: number
  people: readonly CompactPerson[]
  personOf: ReadonlyMap<number, CompactPerson>
  /** Familles où la personne est enfant. */
  parentFamilies: ReadonlyMap<number, readonly CompactFamily[]>
  /** Familles où la personne est conjoint. */
  unions: ReadonlyMap<number, readonly CompactFamily[]>
  places: readonly string[]
  positions: PlaceMarks
  marks: Marks
  /** Liens qui ne sont que proposés, quand l'arbre est dessiné avec ses brouillons : voir core/tree/drafts.ts. */
  draftLinks?: ReadonlySet<string>
}

export function indexTree({ importedAt, people, families, places = [], positions = {}, marks = {} }: CompactTree): TreeIndex {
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
  return { importedAt, people, personOf: new Map(people.map((person) => [person.id, person])), parentFamilies, unions, places, positions, marks }
}

export const jobsOf = ({ job, jobs }: CompactPerson): readonly CompactJob[] => jobs ?? (job ? [{ text: job }] : [])

export const hasChildren = ({ unions }: TreeIndex, id: number) => (unions.get(id) ?? []).some(({ children }) => children.length > 0)

export interface ParentEntry {
  familyId: number
  people: CompactPerson[]
  pedigree?: string
  /** Présent si l'un de ces parents n'adopte pas : ceux qui adoptent. */
  adopterIds?: number[]
}

/**
 * Ceux qui adoptent cet enfant dans cette famille. undefined si la filiation n'est pas une adoption. L'enfant qu'adopte le
 * mari de sa mère est dans la famille de ce couple : un parent déjà connu par le sang n'adopte pas, sauf si l'événement le dit.
 */
export function adoptersOf({ parentFamilies }: Pick<TreeIndex, 'parentFamilies'>, family: CompactFamily, childId: number): readonly number[] | undefined {
  if (family.pedigrees?.[childId] !== 'ADOPTED') return undefined
  const told = family.adopters?.[childId]?.filter((id) => family.partners.includes(id)) ?? []
  if (told.length > 0) return told
  const byBlood = (parentFamilies.get(childId) ?? []).filter(({ pedigrees }) => ![...NOT_BY_BLOOD, 'CHALLENGED'].includes(pedigrees?.[childId] ?? ''))
  const others = family.partners.filter((id) => !byBlood.some(({ partners }) => partners.includes(id)))
  return others.length > 0 ? others : family.partners
}

/** Parents à montrer, avec la nature de chaque filiation. Celui qui n'adopte pas n'est cité qu'avec sa propre filiation, sauf s'il n'en a pas d'autre. */
export function shownParents(parents: readonly ParentEntry[]): { familyId: number; pedigree?: string; people: { person: CompactPerson; pedigree?: string }[] }[] {
  return parents.map(({ familyId, people, pedigree, adopterIds }) => ({
    familyId, ...(pedigree && { pedigree }),
    people: people.flatMap((person) => {
      if (!adopterIds || adopterIds.includes(person.id)) return [{ person, ...(pedigree && { pedigree }) }]
      return parents.some((other) => other.familyId !== familyId && other.people.includes(person)) ? [] : [{ person }]
    }),
  }))
}

export interface Relatives {
  /** Une entrée par famille d'origine : naissance, adoption… */
  parents: ParentEntry[]
  /** `adoptions` : enfants adoptés, avec ceux de ce couple qui adoptent. */
  unions: { familyId: number; partners: CompactPerson[]; children: CompactPerson[]; married?: string; adoptions?: Record<number, CompactPerson[]> }[]
  siblings: CompactPerson[]
  /** Enfants d'une autre union de l'un des parents. */
  halfSiblings: CompactPerson[]
}

/** Proches d'une personne, enfants et fratrie par ordre de naissance. Une filiation en boucle ne pose pas de problème : un seul niveau est lu. */
export function relativesOf(tree: TreeIndex, id: number): Relatives {
  const { personOf, parentFamilies, unions } = tree
  const peopleOf = (ids: Iterable<number>) => [...ids].flatMap((one) => personOf.get(one) ?? [])
  const families = parentFamilies.get(id) ?? []
  const siblings = new Set(families.flatMap((family) => childrenOf(tree, family)))
  siblings.delete(id)
  const halfSiblings = new Set(
    families.flatMap(({ partners }) => partners.flatMap((parent) => (unions.get(parent) ?? []).flatMap((family) => childrenOf(tree, family)))),
  )
  for (const one of [id, ...siblings]) halfSiblings.delete(one)
  return {
    parents: families.map((family) => {
      const pedigree = family.pedigrees?.[id]
      const adopterIds = adoptersOf(tree, family, id)
      return { familyId: family.id, people: peopleOf(family.partners), ...(pedigree && { pedigree }), ...(adopterIds && adopterIds.length < family.partners.length && { adopterIds: [...adopterIds] }) }
    }),
    unions: (unions.get(id) ?? []).map((family) => {
      const adoptions = Object.fromEntries(family.children.flatMap((child) => {
        const adopterIds = adoptersOf(tree, family, child)
        return adopterIds ? [[child, peopleOf(adopterIds)]] : []
      }))
      return {
        familyId: family.id,
        partners: peopleOf(family.partners.filter((one) => one !== id)),
        children: peopleOf(childrenOf(tree, family)),
        ...(family.married && { married: family.married }),
        ...(Object.keys(adoptions).length > 0 && { adoptions }),
      }
    }),
    siblings: peopleOf(siblings),
    halfSiblings: peopleOf(halfSiblings),
  }
}
