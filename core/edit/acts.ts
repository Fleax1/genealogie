import { formatDate } from '../dates/date-format.ts'
import { readDateInput } from '../dates/date-input.ts'
import { parseDate } from '../dates/dates.ts'
import { EditError, isFields, isRank, readLine, readText, rebuild, setText, structure, TEXT_MAX, type EventInput } from './edit.ts'
import { childOf, type GedcomStructure } from '../gedcom/model.ts'
import { eventLabel } from '../text/labels.ts'
import type { Media } from '../tree/person-details.ts'
import { ofPerson } from '../text/names.ts'
import { searchKey } from '../text/text.ts'

/**
 * Un acte est une source GEDCOM : un enregistrement SOUR, son dépôt (REPO), sa cote (CALN), sa transcription (TEXT) et ses
 * images (OBJE). La norme n'a pas de place dans la source pour le registre, la vue et l'adresse web : ils sont dans trois
 * lignes propres à l'application. Les faits que l'acte prouve le citent.
 */
export interface ActFields {
  title: string
  repository: string
  callNumber: string
  register: string
  view: string
  link: string
  transcription: string
}
/** Images envoyées avec un acte, en une fois. */
export const MAX_ACT_IMAGES = 6

export const REGISTER_TAG = '_REGISTER'
export const VIEW_TAG = '_VIEW'
export const LINK_TAG = '_LINK'

export const blankAct = (): ActFields => ({ title: '', repository: '', callNumber: '', register: '', view: '', link: '', transcription: '' })

const textOf = (parent: GedcomStructure | undefined, tag: string) => (parent && childOf(parent, tag)?.payload?.trim()) ?? ''

/** `nameOf` donne le nom d'un dépôt d'après son identifiant. */
export function readAct(source: GedcomStructure, nameOf: (xref: string) => string | undefined): ActFields {
  const link = childOf(source, 'REPO')
  return {
    title: textOf(source, 'TITL') || textOf(source, 'ABBR'),
    repository: link?.pointer === undefined ? '' : (nameOf(link.pointer) ?? ''),
    callNumber: textOf(link, 'CALN'),
    register: textOf(source, REGISTER_TAG),
    view: textOf(source, VIEW_TAG),
    link: textOf(source, LINK_TAG),
    transcription: textOf(source, 'TEXT'),
  }
}

/** Écrit les seuls champs changés. `repositoryOf` rend l'identifiant d'un dépôt, créé au besoin. */
export function writeAct(source: GedcomStructure, before: ActFields, after: ActFields, repositoryOf: (name: string) => string): GedcomStructure {
  if (after.link !== before.link && after.link !== '' && !isWebAddress(after.link)) throw new EditError('Le lien doit commencer par https:// ou http://.')
  let next = source
  for (const [field, tag] of [['title', 'TITL'], ['register', REGISTER_TAG], ['view', VIEW_TAG], ['link', LINK_TAG], ['transcription', 'TEXT']] as const) {
    if (after[field] !== before[field]) next = setText(next, tag, after[field])
  }
  const { repository, callNumber } = after
  if (repository === before.repository && callNumber === before.callNumber) return next
  const at = next.children.findIndex(({ tag }) => tag === 'REPO')
  if (repository === '' && callNumber === '') return at < 0 ? next : rebuild(next, new Map([[at, null]]))
  const old = at < 0 ? structure('REPO') : next.children[at]!
  // « @VOID@ » : une cote sans dépôt connu reste valable pour la norme.
  const pointer = repository === '' ? '@VOID@' : repository === before.repository ? old.pointer! : repositoryOf(repository)
  const link = { ...setText(old, 'CALN', callNumber), pointer }
  return rebuild(next, new Map(at < 0 ? [] : [[at, link]]), at < 0 ? [link] : [])
}

export function isWebAddress(text: string): boolean {
  return /^https?:\/\/[^\s/]+\S*$/i.test(text)
}

// Sortes d'actes.

/** Événements qu'un acte peut prouver, les plus courants d'abord. */
export const ACT_TAGS = ['BIRT', 'CHR', 'MARR', 'DEAT', 'BURI', 'MARB', 'MARC', 'DIV', 'CENS', 'WILL', 'EVEN'] as const
export type ActTag = (typeof ACT_TAGS)[number]
const COUPLE_TAGS: readonly string[] = ['MARR', 'MARB', 'MARC', 'DIV']
/** Vrai si l'acte concerne deux époux. */
export const isCoupleAct = (tag: string) => COUPLE_TAGS.includes(tag)
export const actLabel = (tag: string) => (tag === 'EVEN' ? 'Autre acte' : tag === 'BURI' ? 'Sépulture' : eventLabel(tag))
/** Date de l'autre fait que donne souvent l'acte : « baptisé ce jour, né la veille ». */
export const otherEvent = (tag: string): 'BIRT' | 'DEAT' | undefined => (tag === 'CHR' ? 'BIRT' : tag === 'BURI' ? 'DEAT' : undefined)
/** Un seul dans une vie, ou dans une union : deux dates différentes sont deux versions du même fait. */
const SINGLE_TAGS = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'MARR'])
export const isSingleEvent = (tag: string) => SINGLE_TAGS.has(tag)

/** « Mariage de Jean Témoin et Rose Modèle, 12 mars 1802 ». */
export function actTitle({ tag, type, date }: { tag: string; type: string; date: string }, names: readonly string[]): string {
  const label = tag === 'EVEN' ? type || 'Acte' : actLabel(tag)
  const [first, ...others] = names
  const read = date === '' ? undefined : readDateInput(date)
  const written = read === undefined ? date : formatDate(read)
  return `${label}${first === undefined ? '' : ` ${ofPerson(first)}`}${others.map((name) => ` et ${name}`).join('')}${written === '' ? '' : `, ${written}`}`
}

// Ce que l'acte change à un fait déjà connu.

/** Événement qui reçoit l'acte. `at` null : un nouvel événement. « correct » : la date et le lieu de l'acte remplacent les siens. */
export interface EventPlan {
  at: number | null
  mode: 'cite' | 'correct'
}
export interface KnownEvent {
  at: number
  input: Pick<EventInput, 'tag' | 'type' | 'date' | 'place'>
}

const bounds = (text: string) => {
  const raw = readDateInput(text)
  const date = raw === undefined ? null : parseDate(raw)
  return date && { min: date.min ?? -Infinity, max: date.max ?? Infinity }
}

/**
 * Proposition par défaut : la même date se confirme, une date plus précise corrige, une date contradictoire devient une
 * autre version. Rien de connu n'est donc écrasé par une date qui ne s'accorde pas.
 */
export function planEvent(known: readonly KnownEvent[], { tag, type, date }: { tag: string; type: string; date: string }): EventPlan {
  const same = known.filter(({ input }) => input.tag === tag && (tag !== 'EVEN' || searchKey(input.type) === searchKey(type)))
  const own = bounds(date)
  const isSingle = isSingleEvent(tag)
  for (const { at, input } of same) {
    const other = bounds(input.date)
    if (input.date === date && (date !== '' || isSingle)) return { at, mode: 'cite' }
    if (own && other && own.min === other.min && own.max === other.max) return { at, mode: 'cite' }
  }
  if (!isSingle) return { at: null, mode: 'cite' }
  for (const { at, input } of same) {
    if (date === '') return { at, mode: 'cite' }
    if (input.date === '') return { at, mode: 'correct' }
    const other = bounds(input.date)
    if (!own || !other) continue
    if (own.min >= other.min && own.max <= other.max) return { at, mode: 'correct' }
    if (other.min >= own.min && other.max <= own.max) return { at, mode: 'cite' }
  }
  return { at: null, mode: 'cite' }
}

// Ce que le navigateur reçoit.

export interface ActSummary {
  id: number
  /** Identifiant GEDCOM, pour citer l'acte. */
  xref: string
  title: string
  repository: string
  callNumber: string
  /** Fiches qui le citent. 0 : il reste à rattacher. */
  citedBy: number
  hasText: boolean
  image?: Media
}
export interface ActFact {
  /** Fiche qui cite l'acte : une personne ou une union. */
  recordId: number
  personIds: number[]
  /** Absent si la fiche entière le cite. */
  label?: string
  date?: string
  place?: string
  quality?: string
}
export interface ActDetails {
  id: number
  xref: string
  revision: string
  fields: ActFields
  media: Media[]
  notes: string[]
  facts: ActFact[]
}
export interface ActList {
  acts: ActSummary[]
  /** Dépôts déjà écrits dans cet arbre. */
  repositories: string[]
}

export function readActFields(value: unknown): ActFields | undefined {
  if (!isFields(value)) return undefined
  const fields = blankAct()
  for (const key of ['title', 'repository', 'callNumber', 'register', 'view', 'link'] as const) {
    const text = readLine(value[key])
    if (text === undefined) return undefined
    fields[key] = text
  }
  const transcription = readText(value.transcription, TEXT_MAX)?.trim()
  return transcription === undefined ? undefined : { ...fields, transcription }
}

export const isRanks = (value: unknown): value is number[] => Array.isArray(value) && value.length <= 1000 && value.every(isRank)
