import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { isPhotoName } from '../../core/edit/photos.ts'
import { toLines } from './gedcom.ts'
import type { TestServer } from './server.ts'

type Row = Record<string, unknown>

/**
 * Contenu d'un arbre, sans ce qui change d'un import à l'autre : identifiants internes, noms des fichiers sur le disque,
 * auteurs et dates. Deux arbres au contenu identique donnent la même valeur.
 */
export function contentOf({ db, dataDir }: Pick<TestServer, 'db' | 'dataDir'>, treeId: number) {
  const all = (query: string) => db.$client.prepare(query).all(treeId) as Row[]
  const rows = all('SELECT id, structure FROM records WHERE tree_id = ? ORDER BY position')
  const rankOf = new Map(rows.map(({ id }, rank) => [id, rank]))
  const folder = (db.$client.prepare('SELECT folder FROM imports WHERE tree_id = ? ORDER BY id DESC LIMIT 1').get(treeId) as { folder: string }).folder
  const root = join(dataDir, 'trees', String(treeId))
  const hash = (name: unknown) => (typeof name !== 'string' ? null : createHash('sha256').update(readFileSync(join(root, ...(isPhotoName(name) ? ['photos'] : [folder, 'media']), name))).digest('hex'))
  /** Lignes d'une table, chaque identifiant remplacé par le rang de sa fiche. */
  const table = (name: string) => all(`SELECT * FROM ${name} WHERE tree_id = ?`).map((row) => JSON.stringify(Object.fromEntries(Object.entries(row).flatMap(([key, value]) => {
    if (['tree_id', 'author_id', 'origin', 'created_at', 'size', 'path'].includes(key)) return []
    if (/(^|_)id$|^portrait_of$/.test(key)) return [[key, rankOf.get(value) ?? value]]
    return [[key, ['stored_name', 'portrait'].includes(key) ? hash(value) : value]]
  })))).sort()
  const tree = db.$client.prepare('SELECT root_id FROM trees WHERE id = ?').get(treeId) as { root_id: number }
  return {
    records: rows.map(({ structure }) => JSON.parse(structure as string) as GedcomStructure).filter(({ tag }) => tag !== 'HEAD')
      .flatMap((record) => toLines([record])).map((line) => line.replace(/photos\/\d{24}\.\w+|images\/(photo|portrait)-\d+\.\w+/, 'PHOTO')),
    root: rankOf.get(tree.root_id) ?? null,
    ...Object.fromEntries(['individuals', 'names', 'events', 'family_members', 'associations', 'exemptions', 'place_positions', 'media_files'].map((name) => [name, table(name)])),
  }
}
