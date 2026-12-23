import { and, eq, isNotNull } from 'drizzle-orm'
import { join } from 'node:path'
import { indexTree } from '../../core/tree/compact.ts'
import { branchToCopy, prepareCopy, type CopiedFile, type CopyInput, type CopyPreview, type PreparedCopy } from '../../core/merge/copy-people.ts'
import { EditError } from '../../core/edit/edit.ts'
import type { RecordStore } from '../../core/edit/relatives.ts'
import type { AppDatabase } from '../db/database.ts'
import { changes, mediaFiles } from '../db/schema.ts'
import { dataPaths, MEDIA_FOLDER } from '../files.ts'
import { isPhotoName } from '../../core/edit/photos.ts'
import { prepareFileCopy, type FileCopy } from '../photo-files.ts'
import type { TreeScope } from './access.ts'
import { readFullTree } from './person-queries.ts'
import { arePresent, checkGroups, readGroup, readStoredLinks, type PersonRef } from './person-links.ts'
import { readCurrentImport, readPeople, readVersion } from './queries.ts'
import { openRecordStore, type Reader } from './record-store.ts'

/** Préparation d'une copie d'un arbre à l'autre : l'arbre de départ n'est que lu. L'écriture est dans writer.ts. */

/** Au-delà, la copie occuperait le serveur trop longtemps. */
export const MAX_COPIED_PEOPLE = 2000

export interface PlannedCopy extends PreparedCopy {
  /** Personnes choisies qui sont déjà dans l'autre arbre. */
  present: number
  /** Personne d'où part la copie, dans l'autre arbre. */
  startId: number
  /** Liens « même personne » entre fiches qui existent déjà. */
  joined: [PersonRef, PersonRef][]
  /** Liens « même personne » de chaque nouvelle fiche. */
  added: [PersonRef, PersonRef][]
}

/** Une fiche relue souvent n'est lue qu'une fois : cet arbre ne change pas pendant la copie. */
function remember(store: RecordStore): RecordStore {
  const memo = <Key, Value>(read: (key: Key) => Value) => {
    const known = new Map<Key, Value>()
    return (key: Key) => {
      if (!known.has(key)) known.set(key, read(key))
      return known.get(key)!
    }
  }
  return { ...store, read: memo(store.read), idOf: memo(store.idOf), members: memo(store.members), familiesOf: memo(store.familiesOf) }
}

/** Ce que la copie écrirait. Lève une EditError si elle n'est pas possible. */
export function planCopy(tx: Reader, from: TreeScope, to: TreeScope, { choice, same }: CopyInput, nameFile: (file: CopiedFile) => string | undefined): PlannedCopy {
  const tree = readFullTree(tx, from)
  const people = tree && branchToCopy(indexTree(tree), choice)
  if (!people) throw new EditError('Cette personne n’est plus dans l’arbre.')
  if (people.length > MAX_COPIED_PEOPLE) throw new EditError(`Cette branche compte ${people.length.toLocaleString('fr-FR')} personnes. Une copie en prend ${MAX_COPIED_PEOPLE.toLocaleString('fr-FR')} au plus : choisis une branche plus petite.`)

  const groups = Map.groupBy(readStoredLinks(tx, from).filter(({ state }) => state === 'same'), ({ personId }) => personId)
  const groupOf = (id: number): PersonRef[] => [{ treeId: from.treeId, id }, ...new Map((groups.get(id) ?? []).map(({ other }) => [other.id, other])).values()]
  const present = new Map([...groups].flatMap(([id, links]) => links.flatMap(({ other }) => (other.treeId === to.treeId ? [[id, other.id] as const] : []))))
  const joined: [PersonRef, PersonRef][] = []
  const taken = new Set(present.values())
  for (const { personId, otherId } of same) {
    if (present.get(personId) === otherId) continue
    if (!arePresent(tx, [[from, personId], [to, otherId]])) throw new EditError('Une de ces personnes n’est plus dans son arbre.')
    if (present.has(personId) || taken.has(otherId)) throw new EditError('Une même personne ne peut pas être reliée à deux fiches du même arbre.')
    const [mine, theirs] = [groupOf(personId), readGroup(tx, { treeId: to.treeId, id: otherId })]
    checkGroups(tx, mine, theirs)
    joined.push(...mine.flatMap((a) => theirs.map((b): [PersonRef, PersonRef] => [a, b])))
    present.set(personId, otherId)
    taken.add(otherId)
  }
  const known = new Map(tx.select({ copied: changes.copied }).from(changes).where(and(eq(changes.treeId, to.treeId), isNotNull(changes.copied))).orderBy(changes.id).all()
    .flatMap(({ copied }) => (copied!.from.treeId === from.treeId ? copied!.docs : [])))

  const copy = prepareCopy({ source: remember(openRecordStore(tx, from)), target: openRecordStore(tx, to), people, present, known, nameFile })
  const copies = new Map(copy.created)
  return {
    ...copy, joined,
    present: people.filter((id) => present.has(id)).length,
    startId: (copies.get(choice.personId) ?? present.get(choice.personId))!,
    added: people.flatMap((id) => (copies.has(id) ? groupOf(id).map((one): [PersonRef, PersonRef] => [{ treeId: to.treeId, id: copies.get(id)! }, one]) : [])),
  }
}

const keyOf = (file: CopiedFile) => ('portrait' in file ? file.portrait : `${file.recordId}.${file.position}`)

export interface CopyFiles {
  /** À copier, chacun une fois. */
  files: FileCopy[]
  nameFile: (file: CopiedFile) => string | undefined
  /** Images que la copie ne peut pas emporter. */
  missing: number
  unsupported: number
}
/** Fichiers que demande cette copie, avec le nom qu'ils auront. Rien n'est copié. */
async function findFiles(db: AppDatabase, dataDir: string, from: TreeScope, asked: readonly CopiedFile[]): Promise<CopyFiles> {
  const paths = dataPaths(dataDir)
  const folder = readCurrentImport(db, from)?.folder ?? ''
  const rows = new Map(db.select().from(mediaFiles).where(eq(mediaFiles.treeId, from.treeId)).all().map((row) => [`${row.recordId}.${row.position}`, row]))
  const pathOf = (name: string) => (isPhotoName(name) ? join(paths.photos(from.treeId), name) : join(paths.import(from.treeId, folder), MEDIA_FOLDER, name))
  const [byPath, names] = [new Map<string, FileCopy | 'missing' | 'unsupported'>(), new Map<string, string>()]
  const counts = { missing: 0, unsupported: 0 }
  for (const one of new Map(asked.map((file) => [keyOf(file), file])).values()) {
    const stored = 'portrait' in one ? one.portrait : rows.get(keyOf(one))?.storedName
    const path = stored && pathOf(stored)
    if (path && !byPath.has(path)) byPath.set(path, await prepareFileCopy(path))
    const found = path ? byPath.get(path)! : 'missing'
    if (typeof found === 'string') counts[found]++
    else names.set(keyOf(one), found.name)
  }
  return { ...counts, files: [...byPath.values()].filter((one) => typeof one !== 'string'), nameFile: (file) => names.get(keyOf(file)) }
}

/** Prépare la copie et ses fichiers, sans rien écrire. undefined si un des deux arbres a changé depuis la demande. Lève une EditError si elle n'est pas possible. */
export async function readCopy(db: AppDatabase, dataDir: string, from: TreeScope, to: TreeScope, input: CopyInput): Promise<{ preview: CopyPreview; files: CopyFiles } | undefined> {
  const asked: CopiedFile[] = []
  const plan = db.transaction((tx) => {
    if (readVersion(tx, from) !== input.version || (readVersion(tx, to) ?? '') !== input.otherVersion) return undefined
    const { counts, present, apart } = planCopy(tx, from, to, input, (file) => void asked.push(file))
    return { counts, present, apart: readPeople(tx, to, apart).map(({ name }) => name) }
  })
  if (!plan) return undefined
  const files = await findFiles(db, dataDir, from, asked)
  return { files, preview: { ...plan, size: files.files.reduce((sum, { size }) => sum + size, 0), missing: files.missing, unsupported: files.unsupported } }
}
