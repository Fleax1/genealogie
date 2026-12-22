import { and, asc, eq, inArray } from 'drizzle-orm'
import { childOf, type GedcomStructure } from '../../core/gedcom/model.ts'
import type { AppDatabase } from '../db/database.ts'
import { records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'

/** Actes saisis dans l'application : un import les garde, avec leur dépôt et leurs images. L'écriture est dans writer.ts. */

type Reader = Pick<AppDatabase, 'select'>

export const actTitleOf = (source: GedcomStructure) => childOf(source, 'TITL')?.payload ?? childOf(source, 'ABBR')?.payload ?? 'Acte sans titre'

const isKept = ({ treeId }: TreeScope) => and(eq(records.treeId, treeId), eq(records.origin, 'manual'), inArray(records.kind, ['SOUR', 'REPO']))

/** Numéros des actes et des dépôts créés dans l'application. */
export const readKeptActs = (db: Reader, scope: TreeScope): Set<number> =>
  new Set(db.select({ id: records.id }).from(records).where(isKept(scope)).all().map(({ id }) => id))

/** Les actes entiers, chacun avec son dépôt, qu'il vienne ou non du fichier. */
export function readKeptActRecords(db: Reader, scope: TreeScope) {
  const rows = db.select().from(records).where(and(eq(records.treeId, scope.treeId), inArray(records.kind, ['SOUR', 'REPO']))).orderBy(asc(records.position)).all()
  const repositories = new Map<string, (typeof rows)[number]>()
  for (const row of rows) if (row.kind === 'REPO' && row.xref !== null && !repositories.has(row.xref)) repositories.set(row.xref, row)
  return rows.filter(({ kind, origin }) => kind === 'SOUR' && origin === 'manual').map((act) => {
    const pointer = childOf(act.structure, 'REPO')?.pointer
    return { act, repository: pointer === undefined ? undefined : repositories.get(pointer) }
  })
}
