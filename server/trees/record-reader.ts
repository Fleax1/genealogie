import { and, asc, eq } from 'drizzle-orm'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import type { RecordReader, StoredRecord } from '../../core/tree/person-details.ts'
import { isPhotoName } from '../../core/edit/photos.ts'
import type { AppDatabase } from '../db/database.ts'
import { mediaFiles, records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'

/** Accès aux fiches citées d'un arbre. `clean` retire ce que l'utilisateur ne peut pas voir. Une fiche citée plusieurs fois n'est lue qu'une fois. */
export function openRecordReader(tx: Pick<AppDatabase, 'select'>, { treeId }: TreeScope, clean: (structure: GedcomStructure) => GedcomStructure = (one) => one): RecordReader {
  const known = new Map<string, StoredRecord | undefined>()
  return {
    find(xref) {
      if (!known.has(xref)) {
        const record = tx
          .select({ id: records.id, structure: records.structure })
          .from(records)
          .where(and(eq(records.treeId, treeId), eq(records.xref, xref)))
          .orderBy(asc(records.position))
          .limit(1)
          .get()
        known.set(xref, record ? { ...record, structure: clean(record.structure) } : undefined)
      }
      return known.get(xref)
    },
    filesOf: (recordId) =>
      tx
        .select({ position: mediaFiles.position, path: mediaFiles.path, state: mediaFiles.state, storedName: mediaFiles.storedName })
        .from(mediaFiles)
        .where(and(eq(mediaFiles.treeId, treeId), eq(mediaFiles.recordId, recordId)))
        .orderBy(asc(mediaFiles.position))
        .all()
        .map(({ storedName, ...file }) => ({ ...file, ...(storedName !== null && isPhotoName(storedName) && { isPhoto: true }) })),
  }
}
