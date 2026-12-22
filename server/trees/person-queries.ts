import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import type { CompactFamily, CompactPerson, CompactTree } from '../../core/compact.ts'
import { lifespan, yearLabel } from '../../core/lifespan.ts'
import { displayName } from '../../core/names.ts'
import { describePerson, type PersonDetails, type RecordReader, type StoredRecord } from '../../core/person-details.ts'
import type { AppDatabase } from '../db/database.ts'
import { associations, events, familyMembers, individuals, mediaFiles, names, records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { readCurrentImport } from './queries.ts'

/** undefined tant qu'aucun fichier n'a été importé. */
export function readCompactTree(db: AppDatabase, scope: TreeScope): CompactTree | undefined {
  // Une seule transaction : un import qui se termine entre deux lectures ne mélange pas deux versions.
  return db.transaction((tx) => {
    const { treeId } = scope
    const current = readCurrentImport(tx, scope)
    if (!current) return undefined
    const people = new Map<number, CompactPerson>()
    const persons = tx
      .select({ id: individuals.id, sex: individuals.sex })
      .from(individuals)
      .innerJoin(records, and(eq(records.treeId, individuals.treeId), eq(records.id, individuals.id)))
      .where(eq(individuals.treeId, treeId))
      .orderBy(asc(records.position))
      .all()
    for (const { id, sex } of persons) people.set(id, { id, given: '', surname: '', ...(sex && { sex }) })

    const knownNames = tx
      .select({ id: names.individualId, position: names.position, given: names.given, surname: names.surname })
      .from(names)
      .where(eq(names.treeId, treeId))
      .orderBy(asc(names.individualId), asc(names.position))
      .all()
    for (const { id, position, given, surname } of knownNames) {
      const person = people.get(id)!
      if (position === 0) Object.assign(person, { given, surname })
      else (person.otherNames ??= []).push(displayName({ given, surname }))
    }

    // La première date de chaque sorte l'emporte, comme partout : c'est celle que le fichier préfère.
    const dates = new Map<number, Record<string, string>>()
    const dated = tx
      .select({ id: events.recordId, tag: events.tag, date: events.dateRaw })
      .from(events)
      .where(and(eq(events.treeId, treeId), inArray(events.tag, ['BIRT', 'DEAT', 'MARR']), isNotNull(events.dateRaw)))
      .orderBy(asc(events.recordId), asc(events.position))
      .all()
    for (const { id, tag, date } of dated) {
      const known = dates.get(id) ?? {}
      known[tag] ??= date!
      dates.set(id, known)
    }
    for (const [id, { BIRT, DEAT }] of dates) {
      const person = people.get(id)
      const life = person && lifespan(BIRT, DEAT)
      if (life) person.life = life
    }

    const families = new Map<number, CompactFamily>()
    const members = tx
      .select()
      .from(familyMembers)
      .where(eq(familyMembers.treeId, treeId))
      .orderBy(asc(familyMembers.position))
      .all()
    for (const { familyId, individualId, role, pedigree } of members) {
      let family = families.get(familyId)
      if (!family) {
        const married = yearLabel(dates.get(familyId)?.MARR ?? '')
        family = { id: familyId, partners: [], children: [], ...(married && { married }) }
        families.set(familyId, family)
      }
      if (role === 'partner') family.partners.push(individualId)
      else {
        family.children.push(individualId)
        if (pedigree) (family.pedigrees ??= {})[individualId] = pedigree
      }
    }
    return { importedAt: current.createdAt, people: [...people.values()], families: [...families.values()] }
  })
}

/** Familles où une personne est conjoint, dans l'ordre du fichier. */
const unionsOf = (db: Pick<AppDatabase, 'select'>, { treeId }: TreeScope, id: number): StoredRecord[] =>
  db
    .select({ id: records.id, structure: records.structure })
    .from(familyMembers)
    .innerJoin(records, and(eq(records.treeId, familyMembers.treeId), eq(records.id, familyMembers.familyId)))
    .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.individualId, id), eq(familyMembers.role, 'partner')))
    .orderBy(asc(familyMembers.position))
    .all()

export function readPersonDetails(db: AppDatabase, scope: TreeScope, id: number): PersonDetails | undefined {
  return db.transaction((tx) => {
    const { treeId } = scope
    const person = tx
      .select({ id: records.id, structure: records.structure })
      .from(records)
      .where(and(eq(records.treeId, treeId), eq(records.id, id), eq(records.kind, 'INDI')))
      .get()
    if (!person) return undefined

    const partnersOf = (familyId: number) =>
      tx
        .select({ id: familyMembers.individualId })
        .from(familyMembers)
        .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.familyId, familyId), eq(familyMembers.role, 'partner')))
        .orderBy(asc(familyMembers.position))
        .all()
        .map((partner) => partner.id)
    const citedIn = tx
      .select({ id: records.id, kind: records.kind, structure: records.structure })
      .from(associations)
      .innerJoin(records, and(eq(records.treeId, associations.treeId), eq(records.id, associations.recordId)))
      .where(and(eq(associations.treeId, treeId), eq(associations.individualId, id)))
      .orderBy(asc(records.position))
      .all()
      .map(({ kind, ...record }) => ({ ...record, personIds: kind === 'FAM' ? partnersOf(record.id) : [record.id] }))

    // Une même source est citée par plusieurs événements : chaque enregistrement n'est lu qu'une fois.
    const known = new Map<string, StoredRecord | undefined>()
    const reader: RecordReader = {
      find(xref) {
        if (!known.has(xref)) {
          known.set(
            xref,
            tx
              .select({ id: records.id, structure: records.structure })
              .from(records)
              .where(and(eq(records.treeId, treeId), eq(records.xref, xref)))
              .orderBy(asc(records.position))
              .limit(1)
              .get(),
          )
        }
        return known.get(xref)
      },
      filesOf: (recordId) =>
        tx
          .select({ position: mediaFiles.position, path: mediaFiles.path, state: mediaFiles.state })
          .from(mediaFiles)
          .where(and(eq(mediaFiles.treeId, treeId), eq(mediaFiles.recordId, recordId)))
          .orderBy(asc(mediaFiles.position))
          .all(),
    }
    return describePerson({ ...person, families: unionsOf(tx, scope, id), citedIn }, reader)
  })
}

/** Image ou document rangé avec le dernier import. undefined s'il est absent ou hébergé ailleurs. */
export function readMediaFile(db: AppDatabase, scope: TreeScope, recordId: number, position: number) {
  const { treeId } = scope
  const file = db
    .select({ path: mediaFiles.path, storedName: mediaFiles.storedName })
    .from(mediaFiles)
    .where(and(eq(mediaFiles.treeId, treeId), eq(mediaFiles.recordId, recordId), eq(mediaFiles.position, position)))
    .get()
  const folder = readCurrentImport(db, scope)?.folder
  return file?.storedName && folder ? { path: file.path, storedName: file.storedName, folder } : undefined
}
