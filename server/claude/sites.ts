import type { TreeIndex } from '../../core/tree/compact.ts'
import { repositoryFinder, type RepositoryFinder } from '../../core/research/roadmap.ts'
import { gazetteerFor } from '../pdf/gazetteer.ts'

/** Les listes de communes sont lourdes à lire : un arbre garde les siennes tant qu'il est en mémoire, voir sources.ts. */
const known = new WeakMap<TreeIndex, RepositoryFinder>()

/** undefined si les listes de communes manquent. */
export function finderFor(tree: TreeIndex): RepositoryFinder | undefined {
  let find = known.get(tree)
  if (!find) {
    const gazetteer = gazetteerFor(tree.places)
    if (!gazetteer) return undefined
    known.set(tree, (find = repositoryFinder(tree, gazetteer)))
  }
  return find
}
