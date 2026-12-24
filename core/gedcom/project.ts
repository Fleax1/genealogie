import { parseDate, type DateKind } from '../dates/dates.ts'
import { cleanPlace, searchKey } from '../text/text.ts'
import { familyLinks, indexRecords } from './family-links.ts'
import { childOf, VOID_POINTER, type GedcomDataset, type GedcomStructure } from './model.ts'
import { archivePath, isExternalFile } from './report.ts'
import { SUBSTRUCTURES } from './specification.ts'

/** Un enregistrement du fichier, complet. Le reste de ce module n'en est qu'une lecture. */
export interface ProjectedRecord {
  /** Unique dans le fichier, et identique d'une lecture à l'autre du même fichier. */
  key: string
  kind: string
  xref?: string
  structure: GedcomStructure
}

export interface PersonName {
  raw: string
  type?: string
  given: string
  surname: string
  /** Prénoms et nom normalisés, pour chercher et comparer. */
  key: string
}

export interface PersonEvent {
  tag: string
  type?: string
  value?: string
  valueKey?: string
  dateRaw?: string
  datePhrase?: string
  dateKind?: DateKind
  /** Bornes en jours juliens. Absentes si la date n'est pas comprise ou n'a pas de limite de ce côté. */
  dateMin?: number
  dateMax?: number
  placeRaw?: string
  place?: string
  /** Coordonnées du fichier (`MAP`), en degrés. */
  latitude?: number
  longitude?: number
  /** Une source ou une image est citée, directement ou dans une note. */
  hasProof?: true
}

export interface ProjectedIndividual {
  key: string
  xref?: string
  sex?: string
  names: PersonName[]
  events: PersonEvent[]
}

export interface ProjectedFamily {
  key: string
  xref?: string
  events: PersonEvent[]
}

export interface ProjectedLink {
  family: string
  individual: string
  role: 'partner' | 'child'
  side?: 'HUSB' | 'WIFE'
  pedigree?: string
}

/** Personne citée par une fiche : témoin, parrain, voisin… */
export interface ProjectedAssociation {
  record: string
  individual: string
}

export interface ProjectedMedia {
  record: string
  position: number
  /** Valeur du fichier, telle quelle. */
  path: string
  /** Nom de l'entrée dans l'archive. Absent si le fichier est ailleurs. */
  archivePath?: string
}

export interface ProjectedTree {
  records: ProjectedRecord[]
  individuals: ProjectedIndividual[]
  families: ProjectedFamily[]
  links: ProjectedLink[]
  media: ProjectedMedia[]
  associations: ProjectedAssociation[]
}

/** Événements et attributs : les sous-structures qui portent une date et un lieu, sacrements mormons exclus. */
function eventTags(parentType: string): ReadonlySet<string> {
  const tags = (SUBSTRUCTURES[parentType] ?? '').split(' ').flatMap((item) => {
    const [tag = '', type = tag] = item.split(':')
    const allowed = new Set((SUBSTRUCTURES[type] ?? '').split(' ').map((child) => child.split(':')[0]))
    return allowed.has('DATE') && allowed.has('PLAC') && !allowed.has('TEMP') ? [tag] : []
  })
  return new Set(tags)
}
export const INDIVIDUAL_EVENTS = eventTags('record-INDI')
export const FAMILY_EVENTS = eventTags('record-FAM')

export function readName(structure: GedcomStructure): PersonName {
  const raw = structure.payload ?? ''
  const type = childOf(structure, 'TYPE')?.payload
  const [before = '', between = ''] = raw.split('/')
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()
  const given = tidy(childOf(structure, 'GIVN')?.payload ?? before)
  const surname = tidy(childOf(structure, 'SURN')?.payload ?? between)
  return { raw, ...(type && { type }), given, surname, key: searchKey(`${given} ${surname}`) }
}

/** « Nom d’adoption », « nom adoptif », ou le mot anglais d'un autre logiciel. « Nom avant l'adoption » n'en est pas un. */
const ADOPTION_NAME = /^((nom|name|prénom)s? )?(d['’]adoption|adopti(f|on|ve)|adopted|adopted name|adoptive name|adoption name)$/i
/** Type d'un nom : celui de la norme, ou un ajout de l'appli. ADOPTION : nom d'adoption, que la norme n'exprime que par « OTHER » et une phrase. */
export function nameTypeOf(name: GedcomStructure): string {
  const type = childOf(name, 'TYPE')
  const own = type?.payload?.replace(/\s+/g, ' ').trim() ?? ''
  return own === 'OTHER' && ADOPTION_NAME.test(childOf(type!, 'PHRASE')?.payload?.trim() ?? '') ? 'ADOPTION' : own
}

/** Une source sans fiche reste une preuve si elle est décrite sur place. */
const isProof = ({ tag, pointer, children }: GedcomStructure) =>
  (tag === 'SOUR' || tag === 'OBJE') && (pointer !== VOID_POINTER || children.length > 0)
const hasProof = (structure: GedcomStructure): boolean => structure.children.some((child) => isProof(child) || hasProof(child))

/** « NO MARR » sans période : l'événement n'a jamais eu lieu. Avec une période, il a pu avoir lieu à un autre moment. */
const isDenial = (structure: GedcomStructure) => structure.tag === 'NO' && Boolean(structure.payload) && !childOf(structure, 'DATE')

/** « N18.150944 », « W1.5 ». undefined si l'une des deux coordonnées manque ou n'a pas de sens. */
function readMap(place: GedcomStructure | undefined): { latitude: number; longitude: number } | undefined {
  const map = place && childOf(place, 'MAP')
  const degrees = (tag: 'LATI' | 'LONG', signs: string, limit: number) => {
    const [, sign, text] = new RegExp(`^([${signs}])(\\d+(?:\\.\\d+)?)$`, 'i').exec((map && childOf(map, tag)?.payload?.trim()) ?? '') ?? []
    const value = Number(text)
    return text === undefined || value > limit ? undefined : sign!.toUpperCase() === signs[0] ? value : -value
  }
  const [latitude, longitude] = [degrees('LATI', 'NS', 90), degrees('LONG', 'EW', 180)]
  return latitude === undefined || longitude === undefined ? undefined : { latitude, longitude }
}

function readEvent(structure: GedcomStructure): PersonEvent {
  const { tag, payload: value } = structure
  const type = childOf(structure, 'TYPE')?.payload
  const date = childOf(structure, 'DATE')
  const phrase = date && childOf(date, 'PHRASE')?.payload
  const parsed = date?.payload ? parseDate(date.payload) : null
  const place = childOf(structure, 'PLAC')?.payload
  const map = place ? readMap(childOf(structure, 'PLAC')) : undefined
  return {
    tag,
    ...(type && { type }),
    ...(value && { value }),
    ...(value && value !== 'Y' && { valueKey: searchKey(value) }),
    ...(date?.payload && { dateRaw: date.payload }),
    ...(phrase && { datePhrase: phrase }),
    ...(parsed && { dateKind: parsed.kind }),
    ...(parsed && parsed.min !== null && { dateMin: parsed.min }),
    ...(parsed && parsed.max !== null && { dateMax: parsed.max }),
    ...(place && { placeRaw: place, place: cleanPlace(place) }),
    ...map,
    ...(hasProof(structure) && { hasProof: true as const }),
  }
}

/** Ce que la base range d'une personne ou d'une famille : noms et sexe pour la première, événements pour les deux. */
export function readRecord(structure: GedcomStructure): Pick<ProjectedIndividual, 'sex' | 'names' | 'events'> {
  const { tag: kind, children } = structure
  const tags = kind === 'INDI' ? INDIVIDUAL_EVENTS : kind === 'FAM' ? FAMILY_EVENTS : new Set<string>()
  const sex = kind === 'INDI' ? childOf(structure, 'SEX')?.payload : undefined
  return {
    ...(sex && { sex }),
    names: kind === 'INDI' ? children.filter(({ tag }) => tag === 'NAME').map(readName) : [],
    events: [...children.filter(({ tag }) => tags.has(tag)), ...children.filter(isDenial)].map(readEvent),
  }
}

/** Un réimport lit trois arbres presque identiques, qui partagent leurs fiches inchangées : leur lecture se partage aussi. */
const readings = new WeakMap<GedcomStructure, ReturnType<typeof readRecord>>()
function readOnce(structure: GedcomStructure) {
  let reading = readings.get(structure)
  if (!reading) readings.set(structure, (reading = readRecord(structure)))
  return reading
}

/** Lit un GEDCOM en version 7 et en sort ce que la base range. */
export function projectTree({ records: source }: Pick<GedcomDataset, 'records'>): ProjectedTree {
  const tree: ProjectedTree = { records: [], individuals: [], families: [], links: [], media: [], associations: [] }
  const seen = new Map<string, number>()

  for (const structure of source) {
    const { tag: kind, xref, children } = structure
    if (kind === 'TRLR') continue
    const name = xref ?? kind
    const rank = seen.get(name) ?? 0
    seen.set(name, rank + 1)
    const key = `${name}#${rank}`
    const base = { key, ...(xref && { xref }) }
    tree.records.push({ ...base, kind, structure })

    if (kind === 'INDI') {
      tree.individuals.push({ ...base, ...readOnce(structure) })
    } else if (kind === 'FAM') {
      tree.families.push({ ...base, events: readOnce(structure).events })
    } else if (kind === 'OBJE') {
      children
        .filter(({ tag, payload }) => tag === 'FILE' && payload)
        .forEach(({ payload: path = '' }, position) => {
          tree.media.push({ record: key, position, path, ...(!isExternalFile(path) && { archivePath: archivePath(path) }) })
        })
    }
  }

  const { byId } = indexRecords(source)
  // Un lien vise toujours le premier enregistrement qui porte l'identifiant.
  for (const { family, individual, role, side, pedigree } of familyLinks(byId)) {
    tree.links.push({
      family: `${family}#0`,
      individual: `${individual}#0`,
      role,
      ...(side && { side }),
      ...(pedigree && { pedigree }),
    })
  }
  // Les associations d'une personne ou d'une famille, à tout niveau, une fois par personne citée.
  for (const { key, kind, structure } of tree.records) {
    if (kind !== 'INDI' && kind !== 'FAM') continue
    for (const xref of associatesOf(structure)) {
      if (byId.get(xref)?.tag === 'INDI') tree.associations.push({ record: key, individual: `${xref}#0` })
    }
  }
  return tree
}

/** Identifiants des personnes que cite une fiche, à tout niveau. */
export function associatesOf(structure: GedcomStructure, found = new Set<string>()): Set<string> {
  for (const child of structure.children) {
    if (child.tag === 'ASSO' && child.pointer !== undefined) found.add(child.pointer)
    associatesOf(child, found)
  }
  return found
}
