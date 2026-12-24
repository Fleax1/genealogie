import { parseDate } from '../dates/dates.ts'
import type { EditableRecord } from '../edit/edit.ts'
import { childOf, type GedcomStructure } from '../gedcom/model.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS, readName } from '../gedcom/project.ts'
import { isSingleEvent, LINK_TAG, readAct, REGISTER_TAG, VIEW_TAG, type ActFact, type ActFields } from '../edit/acts.ts'
import { eventLabel, nameTypeLabel, qualityLabel, roleLabel } from '../text/labels.ts'
import { displayName } from '../text/names.ts'
import { adoptersIn } from '../edit/adoption.ts'
import { readPortrait, type Crop } from '../edit/photos.ts'
import { readLife } from './life-signs.ts'
import { cleanPlace, htmlText } from '../text/text.ts'

/** Détails d'une fiche, chargés à son ouverture. Les proches viennent de la version compacte de l'arbre. */
export interface PersonDetails {
  id: number
  names: NameDetails[]
  /** Événements de la personne et de ses unions, dans l'ordre chronologique. */
  events: EventDetails[]
  /** Notes, sources et images de la personne entière. */
  about: Attachments
  /** Celles de chaque union, quand il y en a. */
  unions: ({ familyId: number } & Attachments)[]
  /** Personnes liées à la fiche entière, sans événement précis. */
  associates: Associate[]
  /** Actes d'autres personnes où celle-ci est citée. */
  appearances: Appearance[]
  /** D'où vient le portrait. Absent sans portrait, ou si sa photo n'est plus là. */
  portrait?: { recordId: number; crop?: Crop }
  /** Des informations sont retirées, parce qu'elles concernent des personnes vivantes que l'utilisateur ne peut pas voir. */
  isPartial?: true
  /** De quoi remplir les formulaires : la personne, puis ses unions. Absent si l'utilisateur ne peut pas modifier. */
  editable?: EditableRecord[]
}

export interface Attachments {
  notes: Note[]
  citations: Citation[]
  media: Media[]
}

export interface NameDetails extends Attachments {
  text: string
  /** Absent pour le nom principal. */
  label?: string
  nickname?: string
}

export interface EventDetails extends Attachments {
  tag: string
  label: string
  /** Présent pour un événement d'union. */
  familyId?: number
  /** Rang dans l'enregistrement, pour le modifier. Absent si l'utilisateur ne le peut pas. */
  at?: number
  /** Métier, titre, description… */
  value?: string
  /** Texte du fichier. L'affichage en français vient de core/dates/date-format.ts. */
  date?: string
  datePhrase?: string
  place?: string
  address?: string
  age?: string
  cause?: string
  /** Qui adopte, si l'événement le dit. */
  adopterIds?: number[]
  associates: Associate[]
  /** Meilleur niveau de confiance de ses sources, de « 0 » à « 3 ». */
  quality?: string
  /** Une version préférée du même fait est déjà dans la fiche. */
  isOther?: true
}

export interface Note {
  /** Rang parmi les lignes qui la portent, pour la désigner. Seulement pour Claude. */
  at?: number
  text: string
  citations: Citation[]
}

export interface Citation {
  /** Fiche de l'acte. Absente si la source n'est pas dans le fichier. */
  actId?: number
  title: string
  /** Page, cote ou numéro de vue. */
  page?: string
  author?: string
  publication?: string
  repository?: string
  register?: string
  view?: string
  /** Adresse web de l'acte. */
  link?: string
  quality?: string
  /** Texte recopié de la source. */
  text?: string
  notes: string[]
  media: Media[]
}

export type MediaKind = 'image' | 'pdf' | 'other'

export interface Media {
  recordId: number
  position: number
  title: string
  kind: MediaKind
  state: 'stored' | 'missing' | 'external'
  /** Adresse d'origine d'un fichier resté sur le web. */
  url?: string
  /** Légende d'une photo ajoutée dans l'application, vide si elle n'en a pas. Absente pour une image importée. */
  caption?: string
}

export interface Associate {
  /** Absent si le fichier ne donne qu'un texte. */
  personId?: number
  name?: string
  role: string
  /** En vie ou décédée à la date de l'événement, si l'acte le dit. */
  life?: 'alive' | 'dead'
}

export interface Appearance {
  /** La personne, ou les époux, que l'acte concerne. */
  personIds: number[]
  role: string
  event?: string
  date?: string
}

export interface StoredRecord {
  id: number
  structure: GedcomStructure
}

export interface StoredFile {
  position: number
  path: string
  state: Media['state']
  /** Vrai pour une photo ajoutée dans l'application. */
  isPhoto?: boolean
}

/** Accès aux enregistrements d'un seul arbre. */
export interface RecordReader {
  find(xref: string): StoredRecord | undefined
  filesOf(recordId: number): readonly StoredFile[]
}

export interface PersonRecords extends StoredRecord {
  families: readonly StoredRecord[]
  /** Enregistrements d'autres personnes ou familles qui citent celle-ci, avec les personnes concernées. */
  citedIn: readonly (StoredRecord & { personIds: number[] })[]
}

const IMAGE_FILE = /\.(jpe?g|png|gif|webp|bmp|avif)$/i

export const mediaKind = (path: string): MediaKind =>
  IMAGE_FILE.test(path) ? 'image' : /\.pdf$/i.test(path) ? 'pdf' : 'other'

const childrenOf = (parent: GedcomStructure, tag: string) => parent.children.filter((child) => child.tag === tag)
const textOf = (parent: GedcomStructure, tag: string) => childOf(parent, tag)?.payload?.trim() || undefined

/** Une note peut être en HTML : seul son texte est gardé. */
export const noteText = (structure: GedcomStructure): string => {
  const text = structure.payload ?? ''
  return textOf(structure, 'MIME') === 'text/html' ? htmlText(text) : text.trim()
}

/** Ordre dans une vie, pour les événements sans date ou du même jour. */
function stage(tag: string): number {
  if (tag === 'BIRT') return 0
  if (tag === 'CHR' || tag === 'BAPM') return 1
  if (tag === 'DEAT') return 3
  return ['BURI', 'CREM', 'PROB'].includes(tag) ? 4 : 2
}

function sortKey(structure: GedcomStructure): number {
  const raw = childOf(structure, 'SDATE')?.payload ?? childOf(structure, 'DATE')?.payload
  const date = raw === undefined ? null : parseDate(raw)
  const day = date && (date.min ?? date.max)
  if (day !== null) return day
  return stage(structure.tag) < 2 ? -Infinity : stage(structure.tag) > 2 ? Infinity : Number.MAX_SAFE_INTEGER
}

class Describer {
  readonly #reader: RecordReader
  readonly #hasNoteRanks: boolean

  constructor(reader: RecordReader, hasNoteRanks = false) {
    this.#reader = reader
    this.#hasNoteRanks = hasNoteRanks
  }

  #target(structure: GedcomStructure, tag: string): StoredRecord | undefined {
    const record = structure.pointer === undefined ? undefined : this.#reader.find(structure.pointer)
    return record?.structure.tag === tag ? record : undefined
  }

  /** `untitled` nomme une photo sans légende. */
  #media(parent: GedcomStructure, untitled = 'Photo sans légende'): Media[] {
    return childrenOf(parent, 'OBJE').flatMap((link) => {
      const record = this.#target(link, 'OBJE')
      if (!record) return []
      const files = childrenOf(record.structure, 'FILE').filter(({ payload }) => payload)
      return this.#reader.filesOf(record.id).map(({ position, path, state, isPhoto }): Media => {
        const file = files[position]
        const caption = textOf(link, 'TITL')
        const title = caption ?? (file && textOf(file, 'TITL')) ?? (isPhoto ? untitled : (path.split(/[\\/]/).at(-1) ?? path))
        const url = state === 'external' && /^https?:/i.test(path) ? path : undefined
        return { recordId: record.id, position, title, kind: mediaKind(path), state, ...(url && { url }), ...(isPhoto && { caption: caption ?? '' }) }
      })
    })
  }

  /** Notes propres et notes partagées. */
  #noteStructures(parent: GedcomStructure): { note: GedcomStructure; at: number }[] {
    return parent.children.flatMap((child, at) => {
      const note = child.tag === 'NOTE' ? child : child.tag === 'SNOTE' ? this.#target(child, 'SNOTE')?.structure : undefined
      return note && noteText(note) ? [{ note, at }] : []
    })
  }

  #citation(structure: GedcomStructure): Citation {
    const target = this.#target(structure, 'SOUR')
    const source = target?.structure
    const optional = (tag: string) => source && textOf(source, tag)
    const page = textOf(structure, 'PAGE')
    const [author, register, view, address] = [optional('AUTH'), optional(REGISTER_TAG), optional(VIEW_TAG), optional(LINK_TAG)]
    const title = optional('TITL') ?? optional('ABBR') ?? 'Source sans titre'
    const publication = optional('PUBL')
    const link = source && childOf(source, 'REPO')
    const repositoryName = link && textOf(this.#target(link, 'REPO')?.structure ?? link, 'NAME')
    const repository = [repositoryName, link && textOf(link, 'CALN')].filter(Boolean).join(', ')
    const quality = qualityLabel(textOf(structure, 'QUAY') ?? '')
    const data = childOf(structure, 'DATA')
    const text = [data && textOf(data, 'TEXT'), optional('TEXT')].filter(Boolean).join('\n\n')
    // Les notes d'une source ne donnent que leur texte : une source peut se citer elle-même.
    const notes = [structure, ...(source ? [source] : [])].flatMap((one) => this.#noteStructures(one).map(({ note }) => noteText(note)))
    const media = new Map(
      [structure, ...(source ? [source] : [])]
        .flatMap((one) => this.#media(one, title))
        .map((one) => [`${one.recordId}.${one.position}`, one]),
    )
    return {
      ...(target && { actId: target.id }),
      title,
      ...(page && { page }),
      ...(author && { author }),
      ...(publication && { publication }),
      ...(repository && { repository }),
      ...(register && { register }),
      ...(view && { view }),
      ...(address && { link: address }),
      ...(quality && { quality }),
      ...(text && { text }),
      notes,
      media: [...media.values()],
    }
  }

  attachments(parent: GedcomStructure): Attachments {
    const citations = (one: GedcomStructure) => childrenOf(one, 'SOUR').map((link) => this.#citation(link))
    return {
      notes: this.#noteStructures(parent).map(({ note, at }) => ({ text: noteText(note), citations: citations(note), ...(this.#hasNoteRanks && { at }) })),
      citations: citations(parent),
      media: this.#media(parent),
    }
  }

  associates(parent: GedcomStructure): Associate[] {
    return childrenOf(parent, 'ASSO').map((link) => {
      const personId = this.#target(link, 'INDI')?.id
      const name = textOf(link, 'PHRASE')
      const life = readLife(link)
      return { role: readRole(link), ...(personId !== undefined && { personId }), ...(name && { name }), ...(life && { life }) }
    })
  }

  act(source: GedcomStructure): { fields: ActFields; media: Media[]; notes: string[] } {
    const fields = readAct(source, (xref) => {
      const repository = this.#reader.find(xref)?.structure
      return repository?.tag === 'REPO' ? textOf(repository, 'NAME') : undefined
    })
    return { fields, media: this.#media(source, fields.title || 'Source sans titre'), notes: this.#noteStructures(source).map(({ note }) => noteText(note)) }
  }

  name(structure: GedcomStructure, isMain: boolean): NameDetails {
    const type = childOf(structure, 'TYPE')
    const kind = type?.payload?.trim()
    const nickname = textOf(structure, 'NICK')
    return {
      text: displayName(readName(structure)),
      ...((!isMain || kind) && { label: nameTypeLabel(kind || undefined, type && textOf(type, 'PHRASE')) }),
      ...(nickname && { nickname }),
      ...this.attachments(structure),
    }
  }

  event(structure: GedcomStructure, familyId?: number): EventDetails {
    const { tag, payload } = structure
    const date = childOf(structure, 'DATE')
    const datePhrase = date && textOf(date, 'PHRASE')
    const place = cleanPlace(textOf(structure, 'PLAC') ?? '')
    const address = childOf(structure, 'ADDR')
    const lines = address && [address.payload, ...address.children.map((part) => part.payload)]
    const addressText = [...new Set(lines?.map((line) => line?.trim()).filter(Boolean))].join('\n')
    const age = textOf(structure, 'AGE')
    const cause = textOf(structure, 'CAUS')
    const quality = bestQuality(structure)
    const adopterIds = adoptersIn(structure, (xref) => this.#reader.find(xref))
    return {
      tag,
      label: labelOf(structure),
      ...(familyId !== undefined && { familyId }),
      ...(payload?.trim() && payload !== 'Y' && tag !== 'NO' && { value: payload.trim() }),
      ...(date?.payload && { date: date.payload }),
      ...(datePhrase && { datePhrase }),
      ...(place && { place }),
      ...(addressText && { address: addressText }),
      ...(age && { age }),
      ...(cause && { cause }),
      ...(quality && { quality }),
      ...(adopterIds.length > 0 && { adopterIds }),
      associates: this.associates(structure),
      ...this.attachments(structure),
    }
  }
}

const bestQuality = (structure: GedcomStructure): string | undefined =>
  childrenOf(structure, 'SOUR').flatMap((citation) => textOf(citation, 'QUAY') ?? []).filter((one) => /^[0-3]$/.test(one)).sort().at(-1)

function readRole(link: GedcomStructure): string {
  const role = childOf(link, 'ROLE')
  return roleLabel(role?.payload ?? 'OTHER', role && textOf(role, 'PHRASE'))
}

/** « EVEN » et « FACT » portent leur vrai nom dans TYPE. « NO MARR » dit qu'un événement n'a pas eu lieu. */
export function labelOf(structure: GedcomStructure): string {
  const { tag, payload } = structure
  if (tag === 'NO') return `N’a pas eu lieu : ${eventLabel(payload ?? '').toLowerCase()}`
  const type = textOf(structure, 'TYPE')
  if (!type) return eventLabel(tag)
  // « Adoption simple » dit déjà tout.
  if (tag === 'ADOP' && /^adoption\b/i.test(type)) return type.charAt(0).toUpperCase() + type.slice(1)
  return tag === 'EVEN' || tag === 'FACT' ? type : `${eventLabel(tag)} (${type})`
}

function appearancesIn({ structure, personIds }: PersonRecords['citedIn'][number], xref: string): Appearance[] {
  const linksOf = (parent: GedcomStructure) => childrenOf(parent, 'ASSO').filter(({ pointer }) => pointer === xref)
  return [
    ...linksOf(structure).map((link) => ({ personIds, role: readRole(link) })),
    ...structure.children.flatMap((event) => {
      const date = childOf(event, 'DATE')?.payload
      return linksOf(event).map((link) => ({ personIds, role: readRole(link), event: labelOf(event), ...(date && { date }) }))
    }),
  ]
}

export const describeAct = (source: GedcomStructure, reader: RecordReader) => new Describer(reader).act(source)

/** Ce qu'une fiche appuie sur cet acte, dans l'ordre de la fiche. */
export function citedFacts(structure: GedcomStructure, xref: string): Omit<ActFact, 'recordId' | 'personIds'>[] {
  const citationIn = (parent: GedcomStructure): GedcomStructure | undefined => {
    const own = childrenOf(parent, 'SOUR').find(({ pointer }) => pointer === xref)
    return own ?? parent.children.map(citationIn).find((one) => one !== undefined)
  }
  const qualityOf = (citation: GedcomStructure) => {
    const quality = textOf(citation, 'QUAY')
    return quality && { quality }
  }
  return structure.children.flatMap((child) => {
    if (child.tag === 'SOUR') return child.pointer === xref ? [{ ...qualityOf(child) }] : []
    const citation = citationIn(child)
    if (!citation) return []
    const [date, place] = [childOf(child, 'DATE')?.payload, cleanPlace(textOf(child, 'PLAC') ?? '')]
    const label = child.tag === 'NAME' ? 'Nom' : child.tag === 'NOTE' ? 'Note' : INDIVIDUAL_EVENTS.has(child.tag) || FAMILY_EVENTS.has(child.tag) ? labelOf(child) : 'Autre information'
    const value = child.tag === 'OCCU' ? child.payload?.trim() : undefined
    return [{ label: value ? `${label} : ${value}` : label, ...(date && { date }), ...(place && { place }), ...qualityOf(citation) }]
  })
}

const isEmpty = ({ notes, citations, media }: Attachments) => notes.length + citations.length + media.length === 0

export function describePerson({ id, structure, families, citedIn }: PersonRecords, reader: RecordReader, isEditable = false, hasNoteRanks = false): PersonDetails {
  const describer = new Describer(reader, hasNoteRanks)
  const eventsOf = (record: GedcomStructure, tags: ReadonlySet<string>) =>
    record.children.map((event, at) => ({ event, at, isOther: isSingleEvent(event.tag) && record.children.findIndex(({ tag }) => tag === event.tag) < at })).filter(({ event: { tag } }) => tags.has(tag) || tag === 'NO')
  const events = [
    ...eventsOf(structure, INDIVIDUAL_EVENTS).map((one) => ({ ...one, familyId: undefined as number | undefined })),
    ...families.flatMap((family) => eventsOf(family.structure, FAMILY_EVENTS).map((one) => ({ ...one, familyId: family.id }))),
  ].map((one) => ({ ...one, key: sortKey(one.event), stage: stage(one.event.tag) }))
  const portrait = readPortrait(structure)
  const source = portrait?.source === undefined ? undefined : reader.find(portrait.source)
  events.sort((a, b) => (a.key === b.key ? a.stage - b.stage : a.key < b.key ? -1 : 1))

  return {
    id,
    names: childrenOf(structure, 'NAME').map((name, position) => describer.name(name, position === 0)),
    events: events.map(({ event, familyId, at, isOther }) => ({ ...describer.event(event, familyId), ...(isOther && { isOther: true as const }), ...(isEditable && { at }) })),
    about: describer.attachments(structure),
    ...(source && { portrait: { recordId: source.id, ...(portrait?.crop && { crop: portrait.crop }) } }),
    unions: families
      .map((family) => ({ familyId: family.id, ...describer.attachments(family.structure) }))
      .filter((union) => !isEmpty(union)),
    associates: [structure, ...families.map((family) => family.structure)].flatMap((record) => describer.associates(record)),
    appearances: citedIn.flatMap((record) => appearancesIn(record, structure.xref ?? '')),
  }
}
