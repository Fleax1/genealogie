import { displayName } from '../../core/names.ts'
import { buildSearchIndex, searchPeople, type SearchIndex, type SearchResult } from '../../core/search.ts'
import type { GlobalSearchResults } from '../../core/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import type { TreeScope } from './access.ts'
import { readCompactTree } from './person-queries.ts'
import { readCurrentImport } from './queries.ts'

const RESULT_LIMIT = 30

/** Recherche dans plusieurs arbres, avec la même règle que le navigateur. Garde un index par arbre, refait après un import. */
export class TreeSearch {
  readonly #db: AppDatabase
  readonly #indexes = new Map<number, { importId: number; index: SearchIndex }>()

  constructor(db: AppDatabase) {
    this.#db = db
  }

  /** Les droits sont déjà vérifiés : un arbre ne peut être cherché sans son TreeScope. */
  find(scopes: readonly TreeScope[], query: string): GlobalSearchResults {
    const results: (SearchResult & { treeId: number })[] = []
    let total = 0
    for (const scope of scopes) {
      const index = this.#indexOf(scope)
      if (!index) continue
      const found = searchPeople(index, query, RESULT_LIMIT)
      total += found.total
      results.push(...found.results.map((result) => ({ ...result, treeId: scope.treeId })))
    }
    // Le tri est stable : à égalité, chaque arbre garde l'ordre de sa propre recherche.
    results.sort((a, b) => a.gap - b.gap)
    return {
      total,
      results: results.slice(0, RESULT_LIMIT).map(({ person, isClose, treeId }) => ({
        treeId, id: person.id, name: displayName(person), life: person.life ?? '', isClose,
      })),
    }
  }

  #indexOf(scope: TreeScope): SearchIndex | undefined {
    const current = readCurrentImport(this.#db, scope)
    const known = this.#indexes.get(scope.treeId)
    if (known && known.importId === current?.id) return known.index
    const tree = current && readCompactTree(this.#db, scope)
    if (!tree) {
      this.#indexes.delete(scope.treeId)
      return undefined
    }
    const index = buildSearchIndex(tree.people)
    this.#indexes.set(scope.treeId, { importId: current.id, index })
    return index
  }
}
