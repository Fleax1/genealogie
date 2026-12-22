import { and, asc, eq, inArray } from 'drizzle-orm'
import type { CompactEvent, CompactFamily, CompactJob, CompactPerson, CompactSign, CompactTree } from '../../core/compact.ts'
import type { PlaceMark } from '../../core/gazetteer.ts'
import { LIFE_TAGS, presencesIn } from '../../core/life-signs.ts'
import { lifespan, yearLabel } from '../../core/lifespan.ts'
import { BIRTH_TAGS, DEATH_TAGS, eventFrom, type MissingField } from '../../core/missing.ts'
import { readEditable } from '../../core/edit.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { displayName, HIDDEN_NAME } from '../../core/names.ts'
import { describePerson, type PersonDetails, type RecordReader, type StoredRecord } from '../../core/person-details.ts'
import { hideLiving } from '../../core/privacy.ts'
import { canModify } from '../../core/sharing.ts'
import { isPhotoName } from '../../core/photos.ts'
import type { AppDatabase } from '../db/database.ts'
import { associations, events, exemptions, familyMembers, individuals, mediaFiles, names, placePositions, records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { revisionOf } from './history.ts'
import { readPortraits } from './photos.ts'
import { readCurrentImport } from './queries.ts'
import type { Shields } from './shields.ts'

/** L'arbre que cet utilisateur a le droit de voir. undefined tant qu'aucun fichier n'a été importé. */
export function readCompactTree(db: AppDatabase, scope: TreeScope, shields: Shields): CompactTree | undefined {
  // Une seule transaction : un import qui se termine entre deux lectures ne mélange pas deux versions.
  return db.transaction((tx) => {
    const tree = readFullTree(tx, scope)
    const shield = shields.of(tx, scope)
    const shown = tree && shield ? hideLiving(tree, shield.living, shield.isRevealing) : tree
    const portraits = readPortraits(tx, scope, shield)
    for (const person of shown?.people ?? []) {
      const name = portraits.get(person.id)
      // Le nom du fichier change avec le portrait : le navigateur ne montre pas l'ancien.
      if (name) person.portrait = `/api/trees/${scope.treeId}/people/${person.id}/portrait?v=${name.slice(0, 8)}`
    }
    return shown
  })
}

/** L'arbre entier, personnes vivantes comprises : jamais pour une réponse. À appeler dans une transaction. */
export function readFullTree(tx: Pick<AppDatabase, 'select'>, scope: TreeScope): CompactTree | undefined {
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

  const places = new Map<string, number>()
  const eventsOf = new Map<number, (CompactEvent & { tag: string; value: string | null; isDated: boolean })[]>()
  const rows = tx
    .select({
      id: events.recordId, tag: events.tag, value: events.value, date: events.dateRaw, phrase: events.datePhrase,
      place: events.place, latitude: events.latitude, longitude: events.longitude, hasProof: events.hasProof,
    })
    .from(events)
    .where(and(eq(events.treeId, treeId), inArray(events.tag, [...BIRTH_TAGS, ...DEATH_TAGS, ...LIFE_TAGS, 'MARR', 'OCCU', 'NO'])))
    .orderBy(asc(events.recordId), asc(events.position))
    .all()
  const addSign = (id: number, sign: CompactSign) => {
    const person = people.get(id)
    if (person) (person.signs ??= []).push(sign)
  }
  const manual = new Map(tx.select().from(placePositions).where(eq(placePositions.treeId, treeId)).all().map((one) => [one.place, one]))
  const positions: Record<number, PlaceMark> = {}
  /** Rang d'un lieu, avec sa position si le fichier ou l'utilisateur la donne. */
  const rankOf = (place: string, latitude: number | null, longitude: number | null) => {
    const rank = places.get(place) ?? places.size
    if (rank === places.size) places.set(place, rank)
    const own = manual.get(place)
    if (own) positions[rank] = { at: [own.latitude, own.longitude], source: 'manual', ...(own.isApproximate !== null && { isApproximate: own.isApproximate }) }
    // Un même lieu avec deux positions dans le fichier : la première compte.
    else if (latitude !== null && longitude !== null) positions[rank] ??= { at: [latitude, longitude], source: 'file' }
    return rank
  }
  for (const { id, tag, value, date, phrase, place, latitude, longitude, hasProof } of rows) {
    if (LIFE_TAGS.includes(tag)) {
      if (date) addSign(id, { tag, date, ...(place && { place: rankOf(place, latitude, longitude) }) })
      continue
    }
    // La norme : une date, un lieu ou « Y » affirment qu'un événement a eu lieu. Sinon, le fichier en parle seulement.
    if (tag !== 'OCCU' && tag !== 'NO' && !date && !phrase && !place && value !== 'Y') continue
    const rank = place ? rankOf(place, latitude, longitude) : undefined
    const list = eventsOf.get(id) ?? []
    list.push({
      tag, value, isDated: Boolean(date),
      ...(date && { date }), ...(!date && phrase && { phrase }), ...(rank !== undefined && { place: rank }), ...(hasProof && { hasProof }),
    })
    eventsOf.set(id, list)
  }
  for (const { personId, sign } of readPresences(tx, scope)) addSign(personId, sign)
  /** La première date de chaque sorte l'emporte, comme partout : c'est celle que le fichier préfère. */
  const firstDate = (id: number, tag: string) => eventsOf.get(id)?.find((event) => event.tag === tag && event.isDated)?.date
  const denies = (id: number, tag: string) => eventsOf.get(id)?.some((event) => event.tag === 'NO' && event.value === tag) ?? false
  for (const [id, list] of eventsOf) {
    const person = people.get(id)
    if (!person) continue
    const life = lifespan(firstDate(id, 'BIRT'), firstDate(id, 'DEAT'))
    const birth = eventFrom(list, BIRTH_TAGS)
    const death = eventFrom(list, DEATH_TAGS)
    const jobs = list.flatMap(({ tag, value, date, place }): CompactJob[] =>
      tag === 'OCCU' && value?.trim() ? [{ text: value, ...(date && { date }), ...(place !== undefined && { place }) }] : [])
    const [first] = jobs
    const isPlain = jobs.length === 1 && Object.keys(first!).length === 1
    Object.assign(person, {
      ...(life && { life }), ...(birth && { birth }), ...(death && { death }), ...(first && { job: first.text }), ...(first && !isPlain && { jobs }),
      ...(denies(id, 'MARR') && { isNeverMarried: true }),
    })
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
      const married = yearLabel(firstDate(familyId, 'MARR') ?? '')
      const marriage = eventFrom(eventsOf.get(familyId) ?? [], ['MARR'])
      family = {
        id: familyId, partners: [], children: [], ...(married && { married }), ...(marriage && { marriage }),
        ...(denies(familyId, 'MARR') && { isUnmarried: true as const }),
      }
      families.set(familyId, family)
    }
    if (role === 'partner') family.partners.push(individualId)
    else {
      family.children.push(individualId)
      if (pedigree) (family.pedigrees ??= {})[individualId] = pedigree
    }
  }

  const marks: Record<number, MissingField[]> = {}
  for (const { id, field } of tx.select({ id: exemptions.individualId, field: exemptions.field }).from(exemptions).where(eq(exemptions.treeId, treeId)).all()) {
    (marks[id] ??= []).push(field)
  }
  return { importedAt: current.createdAt, people: [...people.values()], families: [...families.values()], places: [...places.keys()], ...(Object.keys(positions).length > 0 && { positions }), marks }
}

/** Témoins, parrains et officiants des événements datés, par personne. Seules les fiches qui citent quelqu'un sont lues. */
function readPresences(tx: Pick<AppDatabase, 'select'>, { treeId }: TreeScope): { personId: number; sign: CompactSign }[] {
  const hosts = tx
    .select({ id: records.id, structure: records.structure })
    .from(records)
    .where(and(eq(records.treeId, treeId), inArray(records.id, tx.select({ id: associations.recordId }).from(associations).where(eq(associations.treeId, treeId)))))
    .orderBy(asc(records.position))
    .all()
  const presences = hosts.flatMap(({ id, structure }) => presencesIn(structure, id))
  if (presences.length === 0) return []
  const ids = new Map<string, number>()
  const known = tx.select({ id: records.id, xref: records.xref }).from(records).where(and(eq(records.treeId, treeId), eq(records.kind, 'INDI'))).orderBy(asc(records.position)).all()
  // Un identifiant en double désigne la première fiche, comme partout.
  for (const { id, xref } of known) if (xref !== null && !ids.has(xref)) ids.set(xref, id)
  return presences.flatMap(({ xref, sign }) => (ids.has(xref) ? [{ personId: ids.get(xref)!, sign }] : []))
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

export function readPersonDetails(db: AppDatabase, scope: TreeScope, id: number, shields: Shields): PersonDetails | undefined {
  return db.transaction((tx) => {
    const { treeId } = scope
    const shield = shields.of(tx, scope)
    const person = tx
      .select({ id: records.id, structure: records.structure })
      .from(records)
      .where(and(eq(records.treeId, treeId), eq(records.id, id), eq(records.kind, 'INDI')))
      .get()
    if (!person) return undefined
    if (shield?.living.has(id)) return hiddenDetails(id)

    let isPartial = false
    /** Retire ce qui parle d'une personne masquée, et le retient pour le dire sur la fiche. */
    const clean = (structure: GedcomStructure, hostId?: number) => {
      const cleaned = shield?.clean(structure, hostId) ?? structure
      if (cleaned !== structure) isPartial = true
      return cleaned
    }
    /** Fiches d'où l'on peut montrer quelque chose. */
    const keepShown = <T extends StoredRecord>(list: T[]): T[] => {
      const shown = list.filter((record) => !shield?.living.has(record.id) && !shield?.hiddenFamilies.has(record.id))
      if (shown.length < list.length) isPartial = true
      return shown.map((record) => ({ ...record, structure: clean(record.structure, record.id) }))
    }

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
    const unions = unionsOf(tx, scope, id)
    const isEditable = canModify(scope)
    const details = describePerson(
      { id, structure: clean(person.structure, id), families: keepShown(unions), citedIn: keepShown(citedIn) },
      reader,
      isEditable,
    )
    if (isEditable) {
      details.editable = [person, ...unions].map(({ id: recordId, structure }) => ({ recordId, revision: revisionOf(structure), ...readEditable(structure) }))
    }
    return isPartial ? { ...details, isPartial } : details
  })
}

const hiddenDetails = (id: number): PersonDetails => {
  const nothing = { notes: [], citations: [], media: [] }
  return { id, names: [{ text: HIDDEN_NAME, ...nothing }], events: [], about: nothing, unions: [], associates: [], appearances: [], isPartial: true }
}

/** Portrait d'une personne. undefined si elle n'en a pas, ou s'il est retiré à cet utilisateur. */
export const readPortraitFile = (db: AppDatabase, scope: TreeScope, personId: number, shields: Shields): string | undefined =>
  readPortraits(db, scope, shields.of(db, scope)).get(personId)

/**
 * Image ou document rangé avec le dernier import, ou photo ajoutée : `folder` est alors null. undefined s'il est absent,
 * hébergé ailleurs ou retiré à cet utilisateur.
 */
export function readMediaFile(db: AppDatabase, scope: TreeScope, recordId: number, position: number, shields: Shields) {
  const { treeId } = scope
  const shield = shields.of(db, scope)
  if (shield && !shield.media.has(recordId)) return undefined
  const file = db
    .select({ path: mediaFiles.path, storedName: mediaFiles.storedName })
    .from(mediaFiles)
    .where(and(eq(mediaFiles.treeId, treeId), eq(mediaFiles.recordId, recordId), eq(mediaFiles.position, position)))
    .get()
  if (file?.storedName && isPhotoName(file.storedName)) return { path: file.path, storedName: file.storedName, folder: null }
  const folder = readCurrentImport(db, scope)?.folder
  return file?.storedName && folder ? { path: file.path, storedName: file.storedName, folder } : undefined
}
