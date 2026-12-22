import { ancestorsOf, directAncestors } from './ancestors.ts'
import type { TreeIndex } from './compact.ts'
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

export interface Branch {
  people: ReadonlySet<number>
  families: ReadonlySet<number>
}

/**
 * Personnes et familles d'une branche. undefined si la personne n'est pas dans l'arbre. L'ascendance est celle du filtre
 * « Ancêtres directs ». La descendance garde les conjoints.
 */
export function branchOf(tree: TreeIndex, { kind, personId }: Exclude<BranchChoice, { kind: 'all' }>): Branch | undefined {
  if (!tree.personOf.has(personId)) return undefined
  let people: Set<number>
  if (kind === 'ancestors') people = new Set(directAncestors(ancestorsOf(tree, personId)))
  else {
    const own = [personId, ...descendantsOf(tree, personId)!.people]
    people = new Set([...own, ...own.flatMap((id) => (tree.unions.get(id) ?? []).flatMap(({ partners }) => partners))])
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
