import { openForClaude, type ClaudeSource } from '../../core/proposals/claude.ts'
import { checkJournal } from '../../core/research/journal.ts'
import type { Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import type { TreeScope } from '../trees/access.ts'
import { readCompactTree } from '../trees/person-queries.ts'
import { readJournal, readMarksPrint, readRootId, readVersion } from '../trees/queries.ts'
import { today, type Shields } from '../trees/shields.ts'

const IDLE = 10 * 60_000

/**
 * Arbre prêt à répondre à Claude, privé de ce que sa connexion ne voit pas. Claude pose plusieurs questions de suite sur le
 * même arbre : le dernier lu est gardé, un seul pour ménager la mémoire, et oublié après un moment sans question.
 */
export class ClaudeSources {
  readonly #db: AppDatabase
  readonly #shields: Shields
  #known: { key: string; shield: Shield | undefined; source: ClaudeSource } | undefined
  #timer: NodeJS.Timeout | undefined

  constructor(db: AppDatabase, shields: Shields) {
    this.#db = db
    this.#shields = shields
  }

  /** undefined si l'arbre est vide. Une connexion de Claude n'ouvre que les arbres de son propriétaire : leur journal est le sien. */
  of(scope: TreeScope): ClaudeSource | undefined {
    const source = this.#tree(scope)
    // Relu à chaque question : une lecture notée à l'instant compte aussitôt.
    return source && { ...source, checkJournal: checkJournal(readJournal(this.#db, scope).readings) }
  }

  #tree(scope: TreeScope): ClaudeSource | undefined {
    const [db, day] = [this.#db, today()]
    const [version, rootId, shield] = [readVersion(db, scope), readRootId(db, scope), this.#shields.of(db, scope)]
    if (version === undefined) return undefined
    const key = [scope.treeId, scope.seesLiving, version, rootId, day, readMarksPrint(db, scope)].join('|')
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => (this.#known = undefined), IDLE).unref()
    if (this.#known?.key === key && this.#known.shield === shield) return this.#known.source
    this.#known = undefined
    const compact = readCompactTree(db, scope, this.#shields)
    if (!compact || compact.people.length === 0) return undefined
    const source = openForClaude(compact, rootId, day)
    this.#known = { key, shield, source }
    return source
  }
}
