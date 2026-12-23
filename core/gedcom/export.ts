import type { Branch } from '../tree/branch.ts'
import { rebuild, structure } from '../edit/edit.ts'
import type { MissingField } from '../research/missing.ts'
import { isPhotoName, PORTRAIT_TAG, readPortrait, typeOfFile, type FileType } from '../edit/photos.ts'
import { citeByName, nameOf } from '../edit/relatives.ts'
import { cleanPlace } from '../text/text.ts'
import { addDoubles, stateLines, type ManualPlace } from './app-lines.ts'
import { VOID_POINTER, type GedcomStructure } from './model.ts'
import { archivePath } from './report.ts'
import { convertTo551, type Loss } from './to551.ts'

/** Prépare les enregistrements d'un arbre pour un fichier GEDCOM. L'écriture des lignes est dans serialize.ts. */

/** GEDCOM 7 avec ses images, GEDCOM 7 seul, ou l'ancienne version pour les logiciels qui ne lisent pas la 7. */
export const EXPORT_FORMATS = ['gdz', 'ged7', 'ged551'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]
export const isExportFormat = (value: unknown): value is ExportFormat => EXPORT_FORMATS.includes(value as ExportFormat)

export interface ExportSource {
  records: readonly { id: number; structure: GedcomStructure }[]
  /** Fichiers cités par les images. */
  media: readonly { recordId: number; path: string; state: 'stored' | 'missing' | 'external'; storedName: string | null }[]
  rootId: number | null
  ignored: ReadonlyMap<number, readonly MissingField[]>
  places: readonly ManualPlace[]
  /** Aucun identifiant du fichier d'origine n'est gardé. */
  renamesAll?: boolean
}
export interface ExportOptions {
  format: ExportFormat
  /** Absente pour tout l'arbre. */
  branch?: Branch
  date: Date
}
/** Fichier à joindre. */
export interface ExportFile {
  /** Nom dans l'archive. */
  entry: string
  storedName: string
  /** Rangé avec les photos de l'application, et non avec l'import. */
  isPhoto: boolean
}
export interface PreparedExport {
  records: GedcomStructure[]
  files: ExportFile[]
  counts: { individuals: number; families: number; sources: number; images: number }
  /** Images citées dont le fichier manque déjà dans l'arbre. */
  missing: number
  losses: Loss[]
}

export const GEDCOM_ENTRY = 'gedcom.ged'
const SOFTWARE = 'GENEALOGIE_WEB'
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const PEOPLE = ['INDI', 'FAM']
/** Liens qui n'ont pas de sens sans la fiche visée. */
const FAMILY_LINKS = ['HUSB', 'WIFE', 'CHIL', 'FAMC', 'FAMS']

function* pointersOf(one: GedcomStructure): Generator<string> {
  if (one.pointer !== undefined && one.pointer !== VOID_POINTER) yield one.pointer
  for (const child of one.children) yield* pointersOf(child)
}

/** Identifiants conformes et uniques. Une fiche garde le sien s'il l'est déjà. */
function nameRecords(records: readonly GedcomStructure[], renamesAll = false): (string | undefined)[] {
  const isValid = (xref: string) => !renamesAll && /^@[A-Z0-9_]{1,20}@$/.test(xref) && xref !== VOID_POINTER
  const used = new Set(records.flatMap(({ xref }) => (xref !== undefined && isValid(xref) ? [xref] : [])))
  const seen = new Set<string>()
  let number = 0
  return records.map(({ tag, xref }) => {
    if (xref === undefined) return undefined
    if (isValid(xref) && !seen.has(xref)) {
      seen.add(xref)
      return xref
    }
    let name: string
    do name = `@${tag.replace(/[^A-Z0-9]/g, '').slice(0, 4)}_${++number}@`
    while (used.has(name))
    used.add(name)
    return name
  })
}

function header(head: GedcomStructure | undefined, date: Date, state: readonly GedcomStructure[]): GedcomStructure {
  const [day, time] = [`${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`, `${date.toISOString().slice(11, 19)}Z`]
  const own = ['GEDC', 'SOUR', 'DATE', 'CHAR']
  return structure('HEAD', undefined, [
    structure('GEDC', undefined, [structure('VERS', '7.0')]),
    structure('SOUR', SOFTWARE, [structure('NAME', 'Généalogie')]),
    structure('DATE', day, [structure('TIME', time)]),
    ...(head?.children.filter(({ tag }) => !own.includes(tag)) ?? []),
    ...state,
  ])
}

export function prepareExport(source: ExportSource, { format, branch, date }: ExportOptions): PreparedExport {
  const isArchive = format === 'gdz'
  const byXref = new Map<string, number>()
  for (const [rank, { structure: { xref } }] of source.records.entries()) if (xref !== undefined && !byXref.has(xref)) byXref.set(xref, rank)

  // Fiches gardées, puis tout ce qu'elles citent : sources, images, dépôts, notes.
  const isPerson = (rank: number) => PEOPLE.includes(source.records[rank]!.structure.tag)
  const kept = new Set<number>()
  if (!branch) source.records.forEach((_, rank) => kept.add(rank))
  else {
    const waiting = [...source.records.keys()].filter((rank) => {
      const { id, structure: { tag } } = source.records[rank]!
      return tag === 'HEAD' || (tag === 'INDI' ? branch.people.has(id) : tag === 'FAM' && branch.families.has(id))
    })
    for (let rank = waiting.pop(); rank !== undefined; rank = waiting.pop()) {
      if (kept.has(rank)) continue
      kept.add(rank)
      for (const pointer of pointersOf(source.records[rank]!.structure)) {
        const target = byXref.get(pointer)
        if (target !== undefined && !kept.has(target) && !isPerson(target)) waiting.push(target)
      }
    }
  }

  const names = nameRecords(source.records.map(({ structure: record }) => record), source.renamesAll)
  /** Remplace un lien, ou l'enlève. */
  const relink = (link: GedcomStructure, isRecordLink: boolean): GedcomStructure[] => {
    const { pointer, tag } = link
    if (pointer === undefined || pointer === VOID_POINTER) return [link]
    const target = byXref.get(pointer)
    if (target !== undefined && kept.has(target)) return names[target] === pointer ? [link] : [{ ...link, pointer: names[target]! }]
    if (target === undefined) return tag.startsWith('_') ? [link] : [{ ...link, pointer: VOID_POINTER }]
    if (FAMILY_LINKS.includes(tag) && (isRecordLink || tag === 'FAMC')) return []
    const { structure: person } = source.records[target]!
    return [person.tag === 'INDI' ? citeByName(link, nameOf(person)) : { ...link, pointer: VOID_POINTER }]
  }
  const visit = (one: GedcomStructure): GedcomStructure => {
    const children = one.children.flatMap((child) => relink(visit(child), one.xref !== undefined))
    return children.length === one.children.length && children.every((child, rank) => child === one.children[rank]) ? one : { ...one, children }
  }

  // Images : les photos de l'application prennent un nom clair, les autres gardent le leur.
  const files = new Map<string, ExportFile>()
  const paths = new Map<string, string>()
  const taken = new Set([GEDCOM_ENTRY, ...source.media.map(({ path }) => archivePath(path).toLowerCase())])
  const freeName = (stem: string, type: FileType) => {
    let name = `images/${stem}.${type}`
    for (let number = 2; taken.has(name); number++) name = `images/${stem}-${number}.${type}`
    taken.add(name)
    return name
  }
  const idsKept = new Set([...kept].map((rank) => source.records[rank]!.id))
  let missing = 0
  for (const { recordId, path, state, storedName } of source.media) {
    if (!idsKept.has(recordId)) continue
    if (state === 'missing') missing++
    if (state !== 'stored' || storedName === null) continue
    const isPhoto = isPhotoName(storedName)
    const entry = isPhoto ? freeName(`photo-${recordId}`, typeOfFile(storedName)) : archivePath(path)
    if (isPhoto) paths.set(path, entry)
    files.set(entry, { entry, storedName, isPhoto })
  }
  const images = files.size

  const rankOf = new Map(source.records.map(({ id }, rank) => [id, rank]))
  const root = rankOf.get(source.rootId ?? -1) ?? -1
  const places = new Set<string>()
  const collect = (one: GedcomStructure) => {
    if (one.tag === 'PLAC' && one.payload) places.add(cleanPlace(one.payload))
    one.children.forEach(collect)
  }
  if (branch) for (const rank of kept) collect(source.records[rank]!.structure)
  const state = stateLines({
    ...(root >= 0 && kept.has(root) && names[root] !== undefined && { root: names[root] }),
    ignored: new Map([...source.ignored].flatMap(([id, fields]) => {
      const name = idsKept.has(id) ? names[rankOf.get(id)!] : undefined
      return name === undefined ? [] : [[name, fields] as const]
    })),
    places: branch ? source.places.filter(({ place }) => places.has(place)) : source.places,
  })

  let portraits = 0
  const added: GedcomStructure[] = []
  const records: GedcomStructure[] = []
  const usedNames = new Set(names)
  let head: GedcomStructure | undefined
  for (const [rank, { id, structure: original }] of source.records.entries()) {
    if (!kept.has(rank) || original.tag === 'TRLR') continue
    let record = visit(original)
    if (original.tag === 'HEAD') {
      head ??= record
      continue
    }
    const xref = names[rank]
    if (xref !== undefined && xref !== record.xref) record = { ...record, xref }
    if (record.tag === 'OBJE') {
      const renamed = record.children.map((child) => (child.tag === 'FILE' && paths.has(child.payload ?? '') ? { ...child, payload: paths.get(child.payload!)! } : child))
      if (renamed.some((child, at) => child !== record.children[at])) record = { ...record, children: renamed }
    }
    if (record.tag === 'INDI') {
      const portrait = readPortrait(record)
      if (portrait) {
        const at = record.children.findIndex(({ tag }) => tag === PORTRAIT_TAG)
        if (isArchive) {
          let image = `@P${id}@`
          for (let number = 2; usedNames.has(image); number++) image = `@P${id}_${number}@`
          usedNames.add(image)
          const entry = freeName(`portrait-${id}`, 'jpg')
          files.set(entry, { entry, storedName: portrait.name, isPhoto: true })
          added.push({ ...structure('OBJE', undefined, [structure('FILE', entry, [structure('FORM', 'image/jpeg')])]), xref: image })
          const children = [...record.children]
          const line = { ...children[at]!, pointer: image }
          delete line.payload
          children[at] = line
          // La première image d'une fiche est celle que les logiciels montrent.
          const first = children.findIndex(({ tag }) => tag === 'OBJE')
          children.splice(first < 0 ? children.length : first, 0, { ...structure('OBJE'), pointer: image })
          record = { ...record, children }
        } else {
          portraits++
          record = { ...record, children: record.children.filter((_, rank) => rank !== at) }
        }
      }
      if (xref !== undefined) {
        const lines = state.ofPerson(xref)
        if (lines.length > 0) record = rebuild(record, new Map(), lines)
      }
    }
    records.push(addDoubles(record, source.places))
  }

  const count = (kind: string) => records.filter(({ tag }) => tag === kind).length
  const counts = { individuals: count('INDI'), families: count('FAM'), sources: count('SOUR'), images }
  const all = [header(head, date, state.head), ...records, ...added, structure('TRLR')]
  const converted = format === 'ged551' ? convertTo551(all) : { records: all, losses: [] }
  const losses: Loss[] = [...(portraits > 0 ? [{ label: 'Portrait choisi dans l’application', count: portraits, isKept: false }] : []), ...converted.losses]
  return { records: converted.records, files: isArchive ? [...files.values()] : [], counts, missing, losses }
}

/** Nom de fichier proposé : « Famille Exemple 2026-12-22.gdz ». */
export function exportFileName(treeName: string, format: ExportFormat, date: string): string {
  // eslint-disable-next-line no-control-regex
  const name = treeName.replace(/[\u0000-\u001F<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|\.+$/g, '').slice(0, 80) || 'Arbre'
  return `${name} ${date}${format === 'ged551' ? ' (5.5.1)' : ''}.${format === 'gdz' ? 'gdz' : 'ged'}`
}
