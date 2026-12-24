import { and, asc, eq, inArray } from 'drizzle-orm'
import { birthClash, deathClash, marriageClash } from '../../core/research/checks.ts'
import type { CompactEvent, CompactFamily, CompactJob, CompactPerson, CompactSign, CompactTree } from '../../core/tree/compact.ts'
import type { PlaceMark } from '../../core/places/gazetteer.ts'
import { LIFE_TAGS, presencesIn } from '../../core/tree/life-signs.ts'
import { lifespan, yearLabel } from '../../core/dates/lifespan.ts'
import { BIRTH_TAGS, DEATH_TAGS, eventFrom, hasHappened } from '../../core/tree/life-events.ts'
import type { MissingField } from '../../core/research/missing.ts'
import { readEditable } from '../../core/edit/edit.ts'
import type { GedcomStructure } from '../../core/gedcom/model.ts'
import { adoptersIn, readAdoption, type Origin } from '../../core/edit/adoption.ts'
import { displayName, HIDDEN_NAME } from '../../core/text/names.ts'
import { describePerson, type PersonDetails, type StoredRecord } from '../../core/tree/person-details.ts'
import { guestTree } from '../../core/tree/privacy.ts'
import { seesProposals } from '../../core/sharing/sharing.ts'
import { isPhotoName } from '../../core/edit/photos.ts'
import type { AppDatabase } from '../db/database.ts'
import { associations, events, exemptions, familyMembers, individuals, mediaFiles, names, placePositions, records } from '../db/schema.ts'
import type { TreeScope } from './access.ts'
import { revisionOf } from './history.ts'
import { readPortraits } from './photos.ts'
import { readCurrentImport } from './queries.ts'
import { openRecordReader } from './record-reader.ts'
import type { Shields } from './shields.ts'

/** L'arbre que cet utilisateur a le droit de voir. undefined tant qu'aucun fichier n'a été importé. */
export function readCompactTree(db: AppDatabase, scope: TreeScope, shields: Shields): CompactTree | undefined {
  // Une seule transaction : un import qui se termine entre deux lectures ne mélange pas deux versions.
  return db.transaction((tx) => {
    const tree = readFullTree(tx, scope)
    const shield = shields.of(tx, scope)
    const shown = tree && shield ? guestTree(tree, shield) : tree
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
  const addSign = (id: number, sign: CompactSign, isDead = false) => {
    const person = people.get(id)
    if (person) (person[isDead ? 'deathSigns' : 'signs'] ??= []).push(sign)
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
    if (tag !== 'OCCU' && tag !== 'NO' && !hasHappened({ value, date, phrase, place })) continue
    const rank = place ? rankOf(place, latitude, longitude) : undefined
    const list = eventsOf.get(id) ?? []
    list.push({
      tag, value, isDated: Boolean(date),
      ...(date && { date }), ...(!date && phrase && { phrase }), ...(rank !== undefined && { place: rank }), ...(hasProof && { hasProof }),
    })
    eventsOf.set(id, list)
  }
  for (const { personId, sign, isDead } of readPresences(tx, scope)) addSign(personId, sign, isDead)
  /** La première date de chaque sorte l'emporte, comme partout : c'est celle que le fichier préfère. */
  const firstDate = (id: number, tag: string) => eventsOf.get(id)?.find((event) => event.tag === tag && event.isDated)?.date
  const denies = (id: number, tag: string) => eventsOf.get(id)?.some((event) => event.tag === 'NO' && event.value === tag) ?? false
  for (const [id, list] of eventsOf) {
    const person = people.get(id)
    if (!person) continue
    const life = lifespan(firstDate(id, 'BIRT'), firstDate(id, 'DEAT'))
    const birth = eventFrom(list, BIRTH_TAGS)
    const death = eventFrom(list, DEATH_TAGS)
    const [birthDates, deathDates] = [birthClash(list), deathClash(list)]
    const jobs = list.flatMap(({ tag, value, date, place }): CompactJob[] =>
      tag === 'OCCU' && value?.trim() ? [{ text: value, ...(date && { date }), ...(place !== undefined && { place }) }] : [])
    const [first] = jobs
    const isPlain = jobs.length === 1 && Object.keys(first!).length === 1
    Object.assign(person, {
      ...(life && { life }), ...(birth && { birth }), ...(death && { death }), ...(first && { job: first.text }), ...(first && !isPlain && { jobs }),
      ...((birthDates || deathDates) && { clashes: { ...(birthDates && { birth: birthDates }), ...(deathDates && { death: deathDates }) } }), ...(denies(id, 'MARR') && { isNeverMarried: true }),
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
      const clash = marriageClash(eventsOf.get(familyId) ?? [])
      family = {
        id: familyId, partners: [], children: [], ...(married && { married }), ...(marriage && { marriage }), ...(clash && { clash }),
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

  for (const { childId, familyId, ids } of readAdopters(tx, scope)) {
    const family = families.get(familyId)
    if (family?.children.includes(childId)) (family.adopters ??= {})[childId] ??= ids
  }

  const marks: Record<number, MissingField[]> = {}
  for (const { id, field } of tx.select({ id: exemptions.individualId, field: exemptions.field }).from(exemptions).where(eq(exemptions.treeId, treeId)).all()) {
    (marks[id] ??= []).push(field)
  }
  return { importedAt: current.createdAt, people: [...people.values()], families: [...families.values()], places: [...places.keys()], ...(Object.keys(positions).length > 0 && { positions }), marks }
}

/** Qui adopte, selon les événements d'adoption. Seules les fiches qui en ont un sont lues. */
function readAdopters(tx: Pick<AppDatabase, 'select'>, scope: TreeScope): { childId: number; familyId: number; ids: number[] }[] {
  const { treeId } = scope
  const people = tx
    .select({ id: records.id, structure: records.structure })
    .from(records)
    .where(and(eq(records.treeId, treeId), eq(records.kind, 'INDI'), inArray(records.id, tx.select({ id: events.recordId }).from(events).where(and(eq(events.treeId, treeId), eq(events.tag, 'ADOP'))))))
    .orderBy(asc(records.position))
    .all()
  const reader = openRecordReader(tx, scope)
  return people.flatMap(({ id: childId, structure }) => structure.children.flatMap((event) => {
    const ids = adoptersIn(event, reader.find)
    const family = ids.length > 0 ? reader.find(readAdoption(event).family) : undefined
    return family ? [{ childId, familyId: family.id, ids }] : []
  }))
}

/** Familles où une personne est enfant, pour dire qui l'adopte. Seules celles que sa fiche cite s'écrivent dans un événement. */
function readOrigins(tx: Pick<AppDatabase, 'select'>, { treeId }: TreeScope, { id, structure }: StoredRecord): Origin[] {
  const cited = structure.children.flatMap(({ tag, pointer }) => (tag === 'FAMC' && pointer !== undefined ? [pointer] : []))
  if (cited.length === 0) return []
  const links = tx
    .select({ familyId: familyMembers.familyId, pedigree: familyMembers.pedigree, family: records.xref })
    .from(familyMembers)
    .innerJoin(records, and(eq(records.treeId, familyMembers.treeId), eq(records.id, familyMembers.familyId)))
    .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.individualId, id), eq(familyMembers.role, 'child')))
    .orderBy(asc(familyMembers.position))
    .all()
  return links.flatMap(({ familyId, pedigree, family }) => {
    if (family === null || !cited.includes(family)) return []
    const partners = tx.select({ id: familyMembers.individualId, side: familyMembers.side }).from(familyMembers)
      .where(and(eq(familyMembers.treeId, treeId), eq(familyMembers.familyId, familyId), eq(familyMembers.role, 'partner'))).orderBy(asc(familyMembers.position)).all()
    return [{ family, ...(pedigree && { pedigree }), partners: partners.flatMap((one) => (one.side ? [{ id: one.id, side: one.side }] : [])) }]
  })
}

/** Témoins, parrains, officiants et parents cités des événements datés, par personne. Seules les fiches qui citent quelqu'un sont lues. */
function readPresences(tx: Pick<AppDatabase, 'select'>, { treeId }: TreeScope): { personId: number; sign: CompactSign; isDead?: true }[] {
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
  return presences.flatMap(({ xref, ...found }) => (ids.has(xref) ? [{ personId: ids.get(xref)!, ...found }] : []))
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

/** `hasRanks` : donne le rang des notes, et celui des événements dans leur fiche même à qui ne peut pas la modifier. Claude en a besoin pour en désigner un. */
export function readPersonDetails(db: AppDatabase, scope: TreeScope, id: number, shields: Shields, hasRanks = false): PersonDetails | undefined {
  return db.transaction((tx) => {
    const { treeId } = scope
    const shield = shields.of(tx, scope)
    const person = tx
      .select({ id: records.id, structure: records.structure })
      .from(records)
      .where(and(eq(records.treeId, treeId), eq(records.id, id), eq(records.kind, 'INDI')))
      .get()
    // Hors de sa branche, un invité a la même réponse que pour une personne absente.
    if (!person || (shield?.branch && !shield.branch.people.has(id))) return undefined
    if (shield?.hidden.has(id)) return hiddenDetails(id)

    let isPartial = false
    /** Retire ce qui parle d'une personne masquée, et le retient pour le dire sur la fiche. */
    const clean = (structure: GedcomStructure, hostId?: number) => {
      const cleaned = shield?.clean(structure, hostId) ?? structure
      if (cleaned !== structure) isPartial = true
      return cleaned
    }
    /** Fiches d'où l'on peut montrer quelque chose. */
    const keepShown = <T extends StoredRecord>(list: T[]): T[] => {
      const shown = list.filter((record) => !shield?.hidden.has(record.id) && !shield?.hiddenFamilies.has(record.id))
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

    const reader = openRecordReader(tx, scope, clean)
    const unions = unionsOf(tx, scope, id)
    // Un contributeur part de la même fiche qu'une modification, mais n'en envoie qu'une proposition.
    const isEditable = seesProposals(scope)
    const details = describePerson(
      { id, structure: clean(person.structure, id), families: keepShown(unions), citedIn: keepShown(citedIn) },
      reader,
      isEditable || hasRanks,
      hasRanks,
    )
    if (isEditable) {
      details.editable = [person, ...unions].map(({ id: recordId, structure }) => ({ recordId, revision: revisionOf(structure), ...readEditable(structure), ...(recordId === id && { origins: readOrigins(tx, scope, person) }) }))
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
