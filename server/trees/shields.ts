import { and, asc, eq, gt, inArray } from 'drizzle-orm'
import { gregorianToJdn } from '../../core/dates/calendars.ts'
import { branchOf } from '../../core/tree/branch.ts'
import { indexTree } from '../../core/tree/compact.ts'
import type { StoredRecord } from '../../core/tree/person-details.ts'
import { hideLiving, livingPeople } from '../../core/tree/privacy.ts'
import { buildShield, type Shield } from '../../core/sharing/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import { records } from '../db/schema.ts'
import { viewOf, type TreeScope } from './access.ts'
import { readFullTree } from './person-queries.ts'
import { readVersion } from './queries.ts'

const PAGE = 1000

/** Jour julien d'aujourd'hui, en temps universel. */
export function today(now = new Date()): number {
  return gregorianToJdn(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate())
}

type Reader = Pick<AppDatabase, 'select'>

/** Enregistrements d'un arbre, par petits paquets : un grand arbre ne tient pas en entier dans la mémoire du serveur. */
function* readRecords(db: Reader, { treeId }: TreeScope, kinds: string[]): Generator<StoredRecord> {
  for (let last = -1; ;) {
    const page = db
      .select({ id: records.id, position: records.position, structure: records.structure })
      .from(records)
      .where(and(eq(records.treeId, treeId), inArray(records.kind, kinds), gt(records.position, last)))
      .orderBy(asc(records.position))
      .limit(PAGE)
      .all()
    yield* page
    if (page.length < PAGE) return
    last = page.at(-1)!.position
  }
}

/**
 * Ce qu'il faut retirer d'un arbre pour qui ne voit pas les personnes vivantes, ou seulement une branche. Toute lecture d'un arbre passe par
 * `of`. Le résultat est gardé jusqu'au prochain import, à la prochaine modification ou au lendemain : une personne peut passer les 100 ans.
 */
export class Shields {
  readonly #known = new Map<string, { treeId: number; version: string; day: number; shield: Shield }>()

  /** undefined si l'utilisateur voit tout, ou si l'arbre est vide. */
  of(db: Reader, scope: TreeScope): Shield | undefined {
    if (scope.seesLiving && !scope.branch) return undefined
    const version = readVersion(db, scope)
    if (version === undefined) return undefined
    const [day, key] = [today(), `${scope.treeId}.${viewOf(scope)}`]
    const known = this.#known.get(key)
    if (known?.version === version && known.day === day) return known.shield
    const whole = readFullTree(db, scope)!
    const tree = indexTree(whole)
    const living = scope.seesLiving ? new Set<number>() : livingPeople(tree, day)
    // La branche part de l'arbre masqué : une adoption qu'il tait n'y fait entrer personne.
    const branch = scope.branch && (branchOf(scope.seesLiving ? tree : indexTree(hideLiving(whole, living)), scope.branch) ?? { people: new Set(), families: new Set() })
    const shield = buildShield({
      tree,
      living,
      branch,
      hosts: () => readRecords(db, scope, ['INDI', 'FAM']),
      shared: () => readRecords(db, scope, ['SOUR', 'OBJE', 'SNOTE']),
    })
    // Les calculs d'une version passée de cet arbre ne serviront plus.
    for (const [old, one] of this.#known) if (one.treeId === scope.treeId && (one.version !== version || one.day !== day)) this.#known.delete(old)
    this.#known.set(key, { treeId: scope.treeId, version, day, shield })
    return shield
  }
}
