import { BRANCH_LABELS, BRANCHES, generationOf, type Ancestors, type Branch } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { lowerFirst } from '../tree/kinship.ts'

/** Au-delà, le nombre de places double à chaque génération : le compte ne dirait plus rien des recherches. */
const DEEPEST = 6

export interface BranchProgress {
  branch: Branch
  /** Nom de famille du grand-parent, ou sa place s'il est inconnu. */
  name: string
  found: number
  expected: number
}
export interface AncestorProgress {
  /** Ancêtres connus, toutes générations comprises. */
  total: number
  /** Dernière génération comptée. La racine est la première. */
  generations: number
  /** Places remplies jusque-là, sur celles qui existent. Un ancêtre présent deux fois en tient deux. */
  found: number
  expected: number
  /** Vide tant qu'aucun grand-parent n'est connu. */
  branches: BranchProgress[]
}

/** Où en est l'ascendance, pour l'accueil d'un arbre. */
export function ancestorProgress({ personOf }: Pick<TreeIndex, 'personOf'>, { numbers }: Ancestors): AncestorProgress {
  const places = [...numbers].flatMap(([id, list]) => list.map((sosa) => ({ id, sosa })))
  const generations = places.reduce((deepest, { sosa }) => Math.min(DEEPEST, Math.max(deepest, generationOf(sosa))), 1)
  const counted = places.filter(({ sosa }) => sosa > 1n && generationOf(sosa) <= generations)

  const branches = generations < 3 ? [] : BRANCHES.map((branch, position): BranchProgress => {
    const head = BigInt(4 + position)
    const isInside = (sosa: bigint) => generationOf(sosa) >= 3 && sosa >> BigInt(generationOf(sosa) - 3) === head
    const person = places.find(({ sosa }) => sosa === head)
    return { branch, name: (person && personOf.get(person.id)?.surname) || BRANCH_LABELS[branch], found: counted.filter(({ sosa }) => isInside(sosa)).length, expected: 2 ** (generations - 2) - 1 }
  })
  const isShared = ({ name }: BranchProgress) => branches.filter((one) => one.name === name).length > 1
  return {
    total: Math.max(0, numbers.size - 1),
    generations,
    found: counted.length,
    expected: 2 ** generations - 2,
    branches: branches.map((one) => (isShared(one) ? { ...one, name: `${one.name}, ${lowerFirst(BRANCH_LABELS[one.branch])}` } : one)),
  }
}
