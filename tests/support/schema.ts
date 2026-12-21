import { is } from 'drizzle-orm'
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core'
import * as schema from '../../server/db/schema.ts'

/** Tables du schéma, selon qu'elles portent ou non un identifiant d'arbre. */
export function schemaTables() {
  const tables = Object.values(schema).flatMap((value) => (is(value, SQLiteTable) ? [getTableConfig(value)] : []))
  const treeColumn = (table: (typeof tables)[number]) => table.columns.find(({ name }) => name === 'tree_id')
  return {
    withTree: tables.filter(treeColumn).map((table) => ({ name: table.name, isRequired: treeColumn(table)!.notNull })),
    without: tables.filter((table) => !treeColumn(table)).map(({ name }) => name),
  }
}
