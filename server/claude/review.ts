import { findIssues, type Issue } from '../../core/research/checks.ts'
import type { ClaudeSource } from '../../core/proposals/claude.ts'
import type { Review } from '../../core/proposals/claude-review.ts'
import type { TreeIndex } from '../../core/tree/compact.ts'
import { findDuplicates, type Duplicate } from '../../core/merge/duplicates.ts'
import type { CitedPerson } from '../../core/research/recurring.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import type { TreeScope } from '../trees/access.ts'
import { readChecks, readCitations, readDistinct } from '../trees/queries.ts'

interface Found {
  issues?: { limits: string; list: Issue[] }
  duplicates?: Duplicate[]
  citations?: CitedPerson[]
}
/** Longs à calculer sur un grand arbre : gardés tant que l'arbre lu est en mémoire. Il change à la moindre modification, voir sources.ts. */
const known = new WeakMap<TreeIndex, Found>()
const foundIn = ({ tree }: ClaudeSource): Found => {
  let found = known.get(tree)
  if (!found) known.set(tree, (found = {}))
  return found
}

/** Ce qui a été jugé normal ou différent, et les seuils, sont relus à chaque question. */
export function issuesOf(db: AppDatabase, scope: TreeScope, source: ClaudeSource): Pick<Review, 'issues' | 'exceptions'> {
  const { limits, exceptions } = readChecks(db, scope)
  const [found, key] = [foundIn(source), JSON.stringify(limits)]
  if (found.issues?.limits !== key) found.issues = { limits: key, list: findIssues(source.tree, source.today, limits) }
  return { issues: found.issues.list, exceptions }
}
export function duplicatesOf(db: AppDatabase, scope: TreeScope, source: ClaudeSource): Pick<Review, 'duplicates' | 'distinct'> {
  return { duplicates: (foundIn(source).duplicates ??= findDuplicates(source.tree)), distinct: readDistinct(db, scope) }
}
export const citationsOf = (db: AppDatabase, scope: TreeScope, source: ClaudeSource, shield: Shield | undefined): CitedPerson[] =>
  (foundIn(source).citations ??= readCitations(db, scope, shield))
