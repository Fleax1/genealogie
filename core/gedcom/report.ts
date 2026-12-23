import { dateShape, parseDate } from '../dates/dates.ts'
import { findParentLoops } from '../tree/pedigree.ts'
import { familyLinks, indexRecords } from './family-links.ts'
import { childOf, VOID_POINTER, type GedcomDataset, type GedcomStructure } from './model.ts'
import { isPlausibleTag } from './parse.ts'
import { DATE_TYPES, POINTER_TARGETS, SUBSTRUCTURES } from './specification.ts'

export interface UnknownTag {
  /** Suite de tags depuis l'enregistrement, par exemple « INDI.BIRT._CERT ». */
  path: string
  isExtension: boolean
  /** Faux si le tag ressemble à un mot de texte : ne pas l'afficher, il peut citer une personne. */
  isPlausible: boolean
  count: number
  firstLine: number
}

export interface GedcomReport {
  version?: string
  encoding: string
  source: { id?: string; version?: string }
  warnings: string[]
  individuals: number
  families: number
  sources: number
  repositories: number
  notes: number
  media: {
    records: number
    files: number
    /** Fichiers cités par une adresse web ou un chemin de l'ordinateur d'origine. */
    external: number
    /** Fichiers locaux absents de l'archive. undefined pour un .ged seul. */
    missing?: number
    /** Fichiers de l'archive que rien ne cite. */
    unused?: number
  }
  unknownTags: UnknownTag[]
  dates: {
    total: number
    understood: number
    /** Dates données en toutes lettres (PHRASE), sans valeur calculable. */
    textOnly: number
    /** Dates non comprises, regroupées par forme, sans leur valeur. */
    notUnderstood: { shape: string; count: number; firstLine: number }[]
  }
  links: {
    total: number
    /** Enregistrement visé absent, d'un autre type, ou identifiant mal écrit. */
    broken: number
    /** Lien noté du côté de la personne ou de la famille, mais pas des deux. */
    oneSided: number
    duplicateIds: number
  }
  loops: { count: number; individuals: number }
  /** Toute ligne du fichier est dans l'un de ces trois groupes. */
  lines: { total: number; interpreted: number; kept: number; unreadable: number }
}

const substructureTypes = new Map(
  Object.entries(SUBSTRUCTURES).map(([type, list]) => [
    type,
    new Map(
      list.split(' ').map((item) => {
        const [tag = '', target = tag] = item.split(':')
        return [tag, target]
      }),
    ),
  ]),
)

function countLines(structure: GedcomStructure): number {
  return structure.children.reduce((sum, child) => sum + countLines(child), structure.lineCount)
}

/** Nombre d'éléments du premier ensemble absents du second. */
function countMissing(items: ReadonlySet<string>, from: ReadonlySet<string>): number {
  return [...items].filter((item) => !from.has(item)).length
}

/** Adresse web ou chemin de l'ordinateur d'origine : le fichier n'est pas dans l'archive. */
export const isExternalFile = (file: string) => /^([a-z][a-z0-9+.-]*:|\/)/i.test(file)

/** Fichiers médias cités et rangés avec le GEDCOM, et nombre de ceux qui sont ailleurs. */
function mediaFiles(records: readonly GedcomStructure[]): { local: Set<string>; external: number } {
  const local = new Set<string>()
  const external = new Set<string>()
  for (const record of records) {
    if (record.tag !== 'OBJE') continue
    for (const { tag, payload } of record.children) {
      if (tag !== 'FILE' || !payload) continue
      if (isExternalFile(payload)) external.add(payload)
      else local.add(archivePath(payload))
    }
  }
  return { local, external: external.size }
}

/** Nom d'une entrée d'archive pour une valeur FILE. macOS écrit parfois les accents décomposés. */
export function archivePath(file: string): string {
  let path = file
  try {
    path = decodeURIComponent(file)
  } catch {
    // Un « % » isolé : le nom est déjà écrit en clair.
  }
  return path.normalize('NFC').replace(/^(\.\/)+/, '')
}

/** `knownTags` : extensions que l'application sait lire. */
export function reportOn(dataset: GedcomDataset, archiveEntries?: readonly string[], knownTags: ReadonlySet<string> = new Set()): GedcomReport {
  const { records } = dataset
  const { byId, duplicateIds } = indexRecords(records)

  const unknown = new Map<string, UnknownTag>()
  const badDates = new Map<string, { shape: string; count: number; firstLine: number }>()
  const dates = { total: 0, understood: 0, textOnly: 0 }
  const links = { total: 0, broken: 0 }
  let interpreted = dataset.absorbedLines
  let kept = 0

  const checkPointer = (structure: GedcomStructure, type?: string) => {
    const target = type === undefined ? undefined : POINTER_TARGETS[type]
    const { pointer } = structure
    // Une extension peut pointer vers n'importe quel enregistrement, mais il doit exister.
    if (pointer === undefined && target === undefined) return
    links.total++
    if (pointer === VOID_POINTER) return
    const record = pointer === undefined ? undefined : byId.get(pointer)
    const isExpected = type === undefined || record?.tag === target
    if (!record || !isExpected) links.broken++
  }

  const checkDate = (structure: GedcomStructure) => {
    dates.total++
    const text = structure.payload ?? ''
    if (parseDate(text)) dates.understood++
    else if (text === '' && childOf(structure, 'PHRASE')) dates.textOnly++
    else {
      const shape = dateShape(text) || '(vide)'
      const known = badDates.get(shape)
      if (known) known.count++
      else badDates.set(shape, { shape, count: 1, firstLine: structure.line })
    }
  }

  const checkUnknownPointers = (structure: GedcomStructure) => {
    checkPointer(structure)
    structure.children.forEach(checkUnknownPointers)
  }

  const visit = (structure: GedcomStructure, parentType: string, parentPath: string) => {
    const { tag } = structure
    const type = substructureTypes.get(parentType)?.get(tag)
    const path = parentPath ? `${parentPath}.${tag}` : tag
    if (type === undefined && knownTags.has(tag)) {
      interpreted += countLines(structure)
      checkUnknownPointers(structure)
      return
    }
    if (type === undefined) {
      kept += countLines(structure)
      checkUnknownPointers(structure)
      const known = unknown.get(path)
      if (known) known.count++
      else {
        unknown.set(path, {
          path,
          isExtension: tag.startsWith('_'),
          isPlausible: isPlausibleTag(tag),
          count: 1,
          firstLine: structure.line,
        })
      }
      return
    }
    interpreted += structure.lineCount
    checkPointer(structure, type)
    if (DATE_TYPES.has(type) && !path.startsWith('HEAD.')) checkDate(structure)
    for (const child of structure.children) visit(child, type, path)
  }
  for (const record of records) visit(record, '', '')

  const { oneSided, parentsOf } = checkFamilies(byId)
  const loops = findParentLoops(parentsOf)

  const count = (tag: string) => records.filter((record) => record.tag === tag).length
  const { local, external } = mediaFiles(records)
  const archived = archiveEntries && new Set(archiveEntries.map((entry) => entry.normalize('NFC')))

  return {
    ...(dataset.version !== undefined && { version: dataset.version }),
    encoding: dataset.encoding,
    source: dataset.source,
    warnings: dataset.warnings,
    individuals: count('INDI'),
    families: count('FAM'),
    sources: count('SOUR'),
    repositories: count('REPO'),
    notes: count('SNOTE'),
    media: {
      records: count('OBJE'),
      files: local.size + external,
      external,
      ...(archived && {
        missing: countMissing(local, archived),
        unused: countMissing(archived, local),
      }),
    },
    unknownTags: [...unknown.values()].sort((a, b) => b.count - a.count),
    dates: { ...dates, notUnderstood: [...badDates.values()].sort((a, b) => b.count - a.count) },
    links: { ...links, oneSided, duplicateIds },
    loops: { count: loops.length, individuals: loops.reduce((sum, loop) => sum + loop.length, 0) },
    lines: { total: dataset.lineTotal, interpreted, kept, unreadable: dataset.unreadable.length },
  }
}

/** Compte les liens notés d'un seul côté, et relève les parents de chacun. */
function checkFamilies(byId: ReadonlyMap<string, GedcomStructure>) {
  const links = familyLinks(byId)
  const partners = new Map<string, string[]>()
  for (const { role, family, individual } of links) {
    if (role === 'partner') partners.set(family, [...(partners.get(family) ?? []), individual])
  }
  const parentsOf = new Map<string, string[]>()
  for (const { role, family, individual } of links) {
    if (role === 'child') parentsOf.set(individual, [...(parentsOf.get(individual) ?? []), ...(partners.get(family) ?? [])])
  }
  return { oneSided: links.filter((link) => !link.inFamily || !link.inIndividual).length, parentsOf }
}
