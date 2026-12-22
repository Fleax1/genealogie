import { and, asc, eq, gt, inArray } from 'drizzle-orm'
import { gregorianToJdn } from '../../core/calendars.ts'
import { indexTree } from '../../core/compact.ts'
import type { StoredRecord } from '../../core/person-details.ts'
import { livingPeople } from '../../core/privacy.ts'
import { buildShield, type Shield } from '../../core/shield.ts'
import type { AppDatabase } from '../db/database.ts'
import { records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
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
 * Ce qu'il faut retirer d'un arbre pour qui ne voit pas les personnes vivantes. Toute lecture d'un arbre passe par
 * `of`. Le résultat est gardé jusqu'au prochain import, à la prochaine modification ou au lendemain : une personne peut passer les 100 ans.
 */
export class Shields {
  readonly #known = new Map<number, { version: string; day: number; shield: Shield }>()

  /** undefined si l'utilisateur voit tout, ou si l'arbre est vide. */
  of(db: Reader, scope: TreeScope): Shield | undefined {
    if (scope.seesLiving) return undefined
    const version = readVersion(db, scope)
    if (version === undefined) return undefined
    const day = today()
    const known = this.#known.get(scope.treeId)
    if (known?.version === version && known.day === day) return known.shield
    const tree = indexTree(readFullTree(db, scope)!)
    const shield = buildShield({
      tree,
      living: livingPeople(tree, day),
      hosts: () => readRecords(db, scope, ['INDI', 'FAM']),
      shared: () => readRecords(db, scope, ['SOUR', 'OBJE', 'SNOTE']),
    })
    this.#known.set(scope.treeId, { version, day, shield })
    return shield
  }
}
