import { displayName } from '../../core/names.ts'
import { buildSearchIndex, searchPeople, type SearchIndex, type SearchResult } from '../../core/search.ts'
import type { Shield } from '../../core/shield.ts'
import type { GlobalSearchResults } from '../../core/trees.ts'
import type { AppDatabase } from '../db/database.ts'
import type { TreeScope } from './access.ts'
import { readCompactTree } from './person-queries.ts'
import { readVersion } from './queries.ts'
import type { Shields } from './shields.ts'

const RESULT_LIMIT = 30

/** Recherche dans plusieurs arbres, avec la même règle que le navigateur. Garde un index par arbre, refait après un import ou une modification. */
export class TreeSearch {
  readonly #db: AppDatabase
  readonly #shields: Shields
  /** Un index à part pour qui ne voit pas les personnes vivantes : elles n'y sont pas. */
  readonly #indexes = new Map<string, { version: string; shield: Shield | undefined; index: SearchIndex }>()

  constructor(db: AppDatabase, shields: Shields) {
    this.#db = db
    this.#shields = shields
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
    const key = `${scope.treeId}.${scope.seesLiving ? 'entier' : 'masqué'}`
    const version = readVersion(this.#db, scope)
    const shield = this.#shields.of(this.#db, scope)
    const known = this.#indexes.get(key)
    if (known && known.version === version && known.shield === shield) return known.index
    const tree = version === undefined ? undefined : readCompactTree(this.#db, scope, this.#shields)
    if (version === undefined || !tree) {
      this.#indexes.delete(key)
      return undefined
    }
    const index = buildSearchIndex(tree.people)
    this.#indexes.set(key, { version, shield, index })
    return index
  }
}
