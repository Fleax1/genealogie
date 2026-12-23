import { gunzipSync, gzipSync } from 'node:zlib'
import { and, asc, eq, gt, sql } from 'drizzle-orm'
import type { UnreadableLine } from '../../core/gedcom/model.ts'
import type { AppDatabase } from '../db/database.ts'
import { exemptions, importBases, mediaFiles, records, trees, treeSnapshots, unreadableLines } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { photosIn } from './photos.ts'

/** État d'un arbre avant un réimport. Les tables qui se lisent dans les fiches n'y sont pas : elles se refont. L'écriture est dans writer.ts. */

type Reader = Pick<AppDatabase, 'select'>

/** Fiches par paquets, avec leur structure en texte : les lire toutes d'un coup prendrait trop de mémoire. */
export function* readRecordPages(db: Reader, { treeId }: TreeScope) {
  for (let last = 0; ;) {
    const page = db.select({
      id: records.id, kind: records.kind, xref: records.xref, position: records.position, text: sql<string>`${records.structure}`.mapWith(String),
      authorId: records.authorId, origin: records.origin, status: records.status, createdAt: records.createdAt,
    }).from(records).where(and(eq(records.treeId, treeId), gt(records.id, last))).orderBy(asc(records.id)).limit(PAGE).all()
    if (page.length === 0) return
    yield page
    last = page.at(-1)!.id
  }
}
const PAGE = 2000

export interface TreeState {
  rootId: number | null
  records: Omit<typeof records.$inferSelect, 'treeId' | 'kind' | 'xref'>[]
  exemptions: (typeof exemptions.$inferSelect)[]
  media: (typeof mediaFiles.$inferSelect)[]
  bases: (typeof importBases.$inferSelect)[]
  unreadable: UnreadableLine[]
}

/** Une première ligne pour tout le reste, puis une ligne par fiche. */
export function packState(db: Reader, scope: TreeScope): { content: Buffer; photos: string[] } {
  const { treeId } = scope
  const state: Omit<TreeState, 'records'> = {
    rootId: db.select({ rootId: trees.rootId }).from(trees).where(eq(trees.id, treeId)).get()!.rootId,
    exemptions: db.select().from(exemptions).where(eq(exemptions.treeId, treeId)).all(),
    media: db.select().from(mediaFiles).where(eq(mediaFiles.treeId, treeId)).all(),
    bases: db.select().from(importBases).where(eq(importBases.treeId, treeId)).all(),
    unreadable: db.select({ line: unreadableLines.line, text: unreadableLines.text }).from(unreadableLines).where(eq(unreadableLines.treeId, treeId)).all(),
  }
  const photos = new Set<string>()
  // Des morceaux compressés mis bout à bout se lisent comme un seul.
  const pack = (text: string) => {
    for (const name of photosIn(text)) photos.add(name)
    return gzipSync(text, { level: 4 })
  }
  const parts = [pack(`${JSON.stringify(state)}\n`)]
  for (const page of readRecordPages(db, scope)) {
    parts.push(pack(page.map(({ text, id, position, authorId, origin, status, createdAt }) =>
      `{"structure":${text},${JSON.stringify({ id, position, authorId, origin, status, createdAt }).slice(1)}\n`).join('')))
  }
  return { content: Buffer.concat(parts), photos: [...photos] }
}

export function readSnapshot(db: Reader, { treeId }: TreeScope): { importId: number; state: TreeState } | undefined {
  const found = db.select().from(treeSnapshots).where(eq(treeSnapshots.treeId, treeId)).get()
  if (!found) return undefined
  const [state, ...rows] = gunzipSync(found.content).toString('utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as unknown)
  const list = (rows as TreeState['records']).sort((a, b) => a.position - b.position || a.id - b.id)
  return { importId: found.importId, state: { ...(state as Omit<TreeState, 'records'>), records: list } }
}
