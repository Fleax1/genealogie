import { ancestorsOf, directAncestors } from './ancestors.ts'
import type { CompactFamily, CompactPerson, CompactTree, TreeIndex } from './compact.ts'
import { descendantsOf } from './descendants.ts'

/** Personnes à exporter : tout l'arbre, ou une branche à partir de quelqu'un. */
export type BranchChoice = { kind: 'all' } | { kind: 'ancestors' | 'descendants'; personId: number }

/** undefined si la demande n'a pas la bonne forme. */
export function readBranch(value: unknown): BranchChoice | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { kind, personId } = value as Record<string, unknown>
  if (kind === 'all') return { kind }
  return (kind === 'ancestors' || kind === 'descendants') && Number.isSafeInteger(personId) ? { kind, personId: personId as number } : undefined
}

/** Branches que l'on partage avec un proche. */
export const SHARE_BRANCH_KINDS = ['ancestors', 'descendants', 'both'] as const
export type ShareBranchKind = (typeof SHARE_BRANCH_KINDS)[number]
export interface ShareBranch {
  kind: ShareBranchKind
  /** Personne d'où part la branche. Si elle n'est plus dans l'arbre, la branche est vide : jamais l'arbre entier. */
  personId: number
}

/** undefined si la demande n'a pas la bonne forme. */
export function readShareBranch(value: unknown): ShareBranch | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { kind, personId } = value as Record<string, unknown>
  return SHARE_BRANCH_KINDS.includes(kind as ShareBranchKind) && Number.isSafeInteger(personId) ? { kind: kind as ShareBranchKind, personId: personId as number } : undefined
}

export interface Branch {
  people: ReadonlySet<number>
  families: ReadonlySet<number>
}

/**
 * Personnes et familles d'une branche. undefined si la personne n'est pas dans l'arbre. L'ascendance est celle du filtre
 * « Ancêtres directs ». La descendance garde les conjoints. Les frères et sœurs n'y sont pas.
 */
export function branchOf(tree: TreeIndex, { kind, personId }: ShareBranch): Branch | undefined {
  if (!tree.personOf.has(personId)) return undefined
  const people = new Set<number>()
  if (kind !== 'descendants') for (const id of directAncestors(ancestorsOf(tree, personId))) people.add(id)
  if (kind !== 'ancestors') {
    const own = [personId, ...descendantsOf(tree, personId)!.people]
    for (const id of [...own, ...own.flatMap((one) => (tree.unions.get(one) ?? []).flatMap(({ partners }) => partners))]) people.add(id)
  }
  // Une famille reste si elle relie deux personnes gardées, ou si tous ceux qu'elle connaît le sont.
  const known = new Map([...tree.unions.values(), ...tree.parentFamilies.values()].flat().map((family) => [family.id, family]))
  const families = [...known.values()].filter(({ partners, children }) => {
    const members = new Set([...partners, ...children])
    const kept = [...members].filter((id) => people.has(id)).length
    return kept >= 2 || (kept > 0 && kept === members.size)
  })
  return { people, families: new Set(families.map(({ id }) => id)) }
}

/** Vrai si cette personne ou cette famille est dans la branche. */
export const isInBranch = ({ people, families }: Branch, id: number): boolean => people.has(id) || families.has(id)

/** L'arbre réduit à une branche. Le reste n'y laisse ni fiche ni numéro. Les textes doivent déjà être nettoyés : core/sharing/shield.ts. */
export function keepBranch(tree: CompactTree, { people, families }: Branch): CompactTree {
  const only = <T>(byPerson: Readonly<Record<number, T>>) => Object.fromEntries(Object.entries(byPerson).filter(([id]) => people.has(Number(id))))
  const kept = tree.families.filter(({ id }) => families.has(id)).map(({ pedigrees, adopters, ...family }): CompactFamily => {
    const shown = only(pedigrees ?? {})
    const shownAdopters = Object.fromEntries(Object.entries(only(adopters ?? {})).filter(([, ids]) => ids.every((id) => people.has(id))))
    return { ...family, partners: family.partners.filter((id) => people.has(id)), children: family.children.filter((id) => people.has(id)), ...(Object.keys(shown).length > 0 && { pedigrees: shown }), ...(Object.keys(shownAdopters).length > 0 && { adopters: shownAdopters }) }
  })
  const partners = new Set(kept.flatMap((family) => family.partners))
  return {
    ...tree,
    people: tree.people.filter(({ id }) => people.has(id)).map((person): CompactPerson => {
      if (!person.isHidden || partners.has(person.id)) return person
      // Le sexe d'une fiche anonyme distingue le père de la mère : ailleurs, il dirait qu'elle a une union hors de la branche.
      const { sex, ...rest } = person
      return sex === undefined ? person : rest
    }),
    families: kept,
    marks: only(tree.marks ?? {}),
  }
}
