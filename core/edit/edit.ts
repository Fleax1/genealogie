import { dateInputText, readDateInput } from '../dates/date-input.ts'
import { childOf, type GedcomStructure } from '../gedcom/model.ts'
import { FAMILY_EVENTS, INDIVIDUAL_EVENTS, nameTypeOf, readName } from '../gedcom/project.ts'
import { nameTypeLabel } from '../text/labels.ts'
import { ADOPTERS, readAdoption, type AdoptionInput, type Origin } from './adoption.ts'

/**
 * Modification d'une fiche. Le formulaire ne montre qu'une partie de l'enregistrement GEDCOM : seuls les champs que
 * l'utilisateur a changés sont réécrits. Sources, images, témoins et tags inconnus restent en place.
 * `at` est le rang d'une ligne dans l'enregistrement, null pour une nouvelle.
 */

export interface NoteInput {
  at: number | null
  text: string
}
export interface NameInput {
  at: number | null
  given: string
  surname: string
  nickname: string
  /** Type de la norme : AKA, MARRIED…, ou ADOPTION, ajout de l'appli lu par `nameTypeOf`. Vide s'il n'est pas donné. */
  type: string
}
export interface EventInput {
  tag: string
  /** Vrai nom d'un événement ou d'une information libre. */
  type: string
  /** Métier, titre, description… */
  value: string
  /** En français, ou en toutes lettres si elle n'est pas comprise. */
  date: string
  place: string
  cause: string
  notes: NoteInput[]
  /** Pour une adoption seulement. Absent d'une demande : ce que dit la fiche ne change pas. */
  adoption?: AdoptionInput
}

/** Acte cité par une information. */
export interface CitationInput {
  at: number | null
  /** Identifiant GEDCOM de l'acte. */
  source: string
  /** Page ou vue, quand l'acte est un registre entier. */
  page: string
  /** Niveau de confiance de la norme, de 0 à 3. Vide s'il n'est pas donné. */
  quality: string
}

export type RecordEdit =
  /** Le premier nom de la liste devient le nom principal. Les autres gardent leur ordre dans la fiche. */
  | { kind: 'identity'; names: NameInput[]; sex: string }
  | { kind: 'notes'; notes: NoteInput[] }
  | { kind: 'event'; at: number | null; event: EventInput }
  | { kind: 'delete-event'; at: number }
  /** Choisit cette version parmi plusieurs événements de la même sorte : la norme préfère la première. */
  | { kind: 'prefer-event'; at: number }
  /** `at` null : les actes cités par la fiche entière. */
  | { kind: 'citations'; at: number | null; citations: CitationInput[] }

/** Contenu modifiable d'une personne ou d'une union. */
export interface EditableRecord {
  recordId: number
  /** Empreinte de l'enregistrement lu : le serveur refuse une modification faite sur une version dépassée. */
  revision: string
  names: NameInput[]
  sex: string
  notes: NoteInput[]
  events: { at: number; input: EventInput; citations: CitationInput[] }[]
  /** Actes cités par la fiche entière. */
  citations: CitationInput[]
  /** Familles où la personne est enfant, pour dire qui l'adopte. */
  origins?: Origin[]
}

/** Saisie refusée. Le message s'adresse à l'utilisateur. */
export class EditError extends Error {
  override name = 'EditError'
}

export const SEXES = ['M', 'F', 'X', 'U'] as const
export const NAME_TYPES = ['AKA', 'BIRTH', 'MAIDEN', 'MARRIED', 'ADOPTION', 'PROFESSIONAL', 'IMMIGRANT', 'OTHER'] as const

/** Proposés à l'ajout, les plus courants d'abord. */
export const PERSON_EVENT_CHOICES = [
  'BIRT', 'CHR', 'DEAT', 'BURI', 'OCCU', 'RESI', 'CENS', 'ADOP', 'EDUC', 'GRAD', 'CREM', 'FCOM', 'CONF', 'ORDN', 'EMIG', 'IMMI', 'NATU', 'RETI', 'WILL', 'PROB',
  'TITL', 'NATI', 'RELI', 'PROP', 'DSCR', 'EVEN', 'FACT',
] as const
export const FAMILY_EVENT_CHOICES = ['MARR', 'MARB', 'MARC', 'ENGA', 'DIV', 'ANUL', 'RESI', 'CENS', 'EVEN', 'FACT'] as const

/** Leur valeur est un texte libre. Pour les autres, la norme n'accepte que « Y ». */
const TEXT_EVENTS = new Set(['OCCU', 'EDUC', 'TITL', 'NATI', 'RELI', 'DSCR', 'CAST', 'PROP', 'RESI', 'FACT', 'EVEN', 'IDNO', 'SSN', 'NCHI', 'NMR'])
export const hasText = (tag: string) => TEXT_EVENTS.has(tag)
/** La norme exige qu'ils soient nommés. */
export const needsType = (tag: string) => tag === 'EVEN' || tag === 'FACT' || tag === 'IDNO'

export const structure = (tag: string, payload?: string, children: GedcomStructure[] = []): GedcomStructure =>
  ({ tag, ...(payload !== undefined && { payload }), children, line: 0, lineCount: 0 })
/** Texte d'une ligne, sans espaces autour. Le formulaire et le fichier se comparent sous cette forme. */
const tidy = (text: string) => text.replace(/[\r\n]+/g, ' ').trim()
const textOf = (parent: GedcomStructure, tag: string) => tidy(childOf(parent, tag)?.payload ?? '')

/** Même structure, avec une autre valeur. Une valeur vide n'est pas écrite. */
function withPayload(before: GedcomStructure, payload: string): GedcomStructure {
  const next = { ...before }
  delete next.payload
  // La ligne du fichier 5.5.1 ne décrit plus cette valeur.
  delete next.original
  return payload === '' ? next : { ...next, payload }
}

/** Remplace, retire (null) ou ajoute des lignes. Un ajout suit la dernière ligne du même tag : l'ordre dit la préférence. */
export function rebuild(parent: GedcomStructure, changes: ReadonlyMap<number, GedcomStructure | null>, added: readonly GedcomStructure[] = []): GedcomStructure {
  const children = parent.children.flatMap((child, at) => {
    const change = changes.get(at)
    return change === null ? [] : [change ?? child]
  })
  for (const child of added) {
    const last = children.findLastIndex(({ tag }) => tag === child.tag)
    children.splice(last < 0 ? children.length : last + 1, 0, child)
  }
  return { ...parent, children }
}

/** Écrit la première ligne d'un tag, ou la retire si le texte est vide. */
export function setText(parent: GedcomStructure, tag: string, text: string, keeps: (child: GedcomStructure) => boolean = () => true): GedcomStructure {
  const at = parent.children.findIndex((child) => child.tag === tag)
  if (at < 0) return text === '' ? parent : rebuild(parent, new Map(), [structure(tag, text)])
  if (text === '') return rebuild(parent, new Map([[at, null]]))
  const child = parent.children[at]!
  return rebuild(parent, new Map([[at, { ...withPayload(child, text), children: child.children.filter(keeps) }]]))
}

// Notes. Une note partagée ou en HTML se lit sur la fiche, mais ne se modifie pas ici.

const isPlainNote = (child: GedcomStructure) => child.tag === 'NOTE' && child.pointer === undefined && textOf(child, 'MIME') !== 'text/html'
const readNotes = (parent: GedcomStructure): NoteInput[] =>
  parent.children.flatMap((child, at) => (isPlainNote(child) ? [{ at, text: child.payload ?? '' }] : []))

function applyNotes(parent: GedcomStructure, notes: readonly NoteInput[]): GedcomStructure {
  const known = new Map(readNotes(parent).map(({ at, text }) => [at, text]))
  const changes = new Map<number, GedcomStructure | null>([...known.keys()].map((at) => [at!, null]))
  const added: GedcomStructure[] = []
  for (const { at, text } of notes) {
    if (at === null) {
      if (text.trim() !== '') added.push(structure('NOTE', text.trim()))
      continue
    }
    if (!known.has(at)) throw new EditError('Cette note n’existe plus.')
    if (text === known.get(at)) changes.delete(at)
    else if (text.trim() !== '') changes.set(at, withPayload(parent.children[at]!, text.trim()))
  }
  return changes.size + added.length === 0 ? parent : rebuild(parent, changes, added)
}

// Actes cités.

export const QUALITIES = ['3', '2', '1', '0'] as const

export const readCitations = (parent: GedcomStructure): CitationInput[] =>
  parent.children.flatMap((child, at) =>
    (child.tag === 'SOUR' && child.pointer !== undefined ? [{ at, source: child.pointer, page: textOf(child, 'PAGE'), quality: textOf(child, 'QUAY') }] : []))

/** Ajoute une citation, ou complète celle qui existe déjà. */
export function cite(parent: GedcomStructure, source: string, quality: string): GedcomStructure {
  const at = parent.children.findIndex((child) => child.tag === 'SOUR' && child.pointer === source)
  if (at >= 0) return rebuild(parent, new Map([[at, setText(parent.children[at]!, 'QUAY', quality)]]))
  return rebuild(parent, new Map(), [{ ...setText(structure('SOUR'), 'QUAY', quality), pointer: source }])
}

function applyCitations(parent: GedcomStructure, citations: readonly CitationInput[]): GedcomStructure {
  const known = new Map(readCitations(parent).map((one) => [one.at!, one]))
  const changes = new Map<number, GedcomStructure | null>([...known.keys()].map((at) => [at, null]))
  const added: GedcomStructure[] = []
  for (const input of citations) {
    const { at, source, page, quality } = input
    const before = at === null ? undefined : known.get(at)
    if (at !== null && before?.source !== source) throw new EditError('Cette source n’est plus citée ici.')
    if (before && isSame(before, input)) {
      changes.delete(at!)
      continue
    }
    if (quality !== (before?.quality ?? '') && quality !== '' && !(QUALITIES as readonly string[]).includes(quality)) throw new EditError('Ce niveau de confiance n’existe pas.')
    const next = setText(setText(at === null ? { ...structure('SOUR'), pointer: source } : parent.children[at]!, 'PAGE', page), 'QUAY', quality)
    if (at === null) added.push(next)
    else changes.set(at, next)
  }
  return changes.size + added.length === 0 ? parent : rebuild(parent, changes, added)
}

// Noms.

function readNameInput(name: GedcomStructure, at: number): NameInput {
  const { given, surname } = readName(name)
  return { at, given, surname, nickname: textOf(name, 'NICK'), type: nameTypeOf(name) }
}
const readNames = (person: GedcomStructure) =>
  person.children.flatMap((child, at) => (child.tag === 'NAME' ? [readNameInput(child, at)] : []))

/** Change une partie d'un nom sans toucher au reste : particule, titre… */
const replaceIn = (part: string, before: string, after: string) =>
  (after !== '' && before !== '' && part.includes(before) ? part.replace(before, () => after) : after)

function writeName(given: string, surname: string): string {
  return [given, surname && `/${surname}/`].filter(Boolean).join(' ')
}

/** La norme n'a pas de mot pour un nom d'adoption : elle demande « OTHER » et une phrase. */
function withNameType(name: GedcomStructure, type: string): GedcomStructure {
  if (type !== 'ADOPTION') return setText(name, 'TYPE', type, () => false)
  const next = setText(name, 'TYPE', 'OTHER', () => false)
  const at = next.children.findIndex(({ tag }) => tag === 'TYPE')
  return rebuild(next, new Map([[at, { ...next.children[at]!, children: [structure('PHRASE', nameTypeLabel(type))] }]]))
}

function applyName(name: GedcomStructure, input: NameInput): GedcomStructure {
  const before = readNameInput(name, 0)
  let next = name
  if (input.given !== before.given || input.surname !== before.surname) {
    const [first = '', between = '', ...rest] = (name.payload ?? '').split('/')
    const given = input.given === before.given ? first.trim() : replaceIn(first, before.given, input.given).trim()
    const surname = input.surname === before.surname ? between : replaceIn(between, before.surname, input.surname)
    next = withPayload(name, [writeName(given, surname.trim()), rest.join('/').trim()].filter(Boolean).join(' '))
    // Les parties détaillées suivent, si le fichier en donne.
    for (const [tag, text] of [['GIVN', input.given], ['SURN', input.surname]] as const) if (childOf(next, tag)) next = setText(next, tag, text)
  }
  if (input.nickname !== before.nickname) next = setText(next, 'NICK', input.nickname)
  return input.type === before.type ? next : withNameType(next, input.type)
}

function newName({ given, surname, nickname, type }: NameInput): GedcomStructure {
  const parts = [['GIVN', given], ['SURN', surname], ['NICK', nickname]] as const
  return withNameType(structure('NAME', writeName(given, surname), parts.flatMap(([tag, text]) => (text === '' ? [] : [structure(tag, text)]))), type)
}

/** La norme préfère le premier nom de la fiche. */
function withFirstName(person: GedcomStructure, main: GedcomStructure | undefined): GedcomStructure {
  const first = person.children.findIndex(({ tag }) => tag === 'NAME')
  const at = main === undefined ? first : person.children.indexOf(main)
  return at === first ? person : { ...person, children: person.children.toSpliced(at, 1).toSpliced(first, 0, main!) }
}

function applyIdentity(person: GedcomStructure, names: readonly NameInput[], sex: string): GedcomStructure {
  const known = new Map(readNames(person).map((name) => [name.at!, name]))
  const changes = new Map<number, GedcomStructure | null>([...known.keys()].map((at) => [at, null]))
  const added: GedcomStructure[] = []
  let main: GedcomStructure | undefined
  for (const input of names) {
    const before = input.at === null ? undefined : known.get(input.at)
    if (input.at !== null && !before) throw new EditError('Ce nom n’existe plus.')
    if (before && isSame(before, input)) {
      changes.delete(input.at!)
      main ??= person.children[input.at!]
      continue
    }
    if (/\//.test(input.given + input.surname)) throw new EditError('Un nom ne peut pas contenir de barre oblique.')
    if (input.given === '' && input.surname === '') {
      if (before || input.nickname !== '') throw new EditError('Donne au moins un prénom ou un nom de famille.')
      continue
    }
    const next = before ? applyName(person.children[input.at!]!, input) : newName(input)
    main ??= next
    if (before) changes.set(input.at!, next)
    else added.push(next)
  }
  const named = withFirstName(changes.size + added.length === 0 ? person : rebuild(person, changes, added), main)
  if (sex === textOf(person, 'SEX')) return named
  if (sex !== '' && !(SEXES as readonly string[]).includes(sex)) throw new EditError('Ce sexe n’existe pas dans la norme.')
  return setText(named, 'SEX', sex)
}

// Événements.

export function readEvent(event: GedcomStructure): EventInput {
  const date = childOf(event, 'DATE')
  return {
    tag: event.tag,
    type: textOf(event, 'TYPE'),
    value: hasText(event.tag) ? (event.payload ?? '').trim() : '',
    date: date?.payload ? tidy(dateInputText(date.payload)) : date ? textOf(date, 'PHRASE') : '',
    place: textOf(event, 'PLAC'),
    cause: textOf(event, 'CAUS'),
    notes: readNotes(event),
    ...(event.tag === 'ADOP' && { adoption: readAdoption(event) }),
  }
}

/** Famille adoptive, et qui y adopte. Un témoin ou un acte cité par l'événement n'en dépend pas. */
function applyAdoption(event: GedcomStructure, { family, by }: AdoptionInput): GedcomStructure {
  const before = readAdoption(event)
  if (family === before.family && (by === before.by || family === '')) return event
  const at = event.children.findIndex(({ tag, pointer }) => tag === 'FAMC' && pointer === before.family)
  if (family === '') return rebuild(event, new Map([[at, null]]))
  const link = setText(at >= 0 && family === before.family ? event.children[at]! : { ...structure('FAMC'), pointer: family }, 'ADOP', by, () => false)
  return at < 0 ? rebuild(event, new Map(), [link]) : rebuild(event, new Map([[at, link]]))
}

function applyDate(event: GedcomStructure, text: string): GedcomStructure {
  const phrase = childOf(event, 'DATE')?.children.filter(({ tag }) => tag === 'PHRASE') ?? []
  // Une date de tri ou une heure du fichier ne vaut plus pour une autre date.
  const undated = rebuild(event, new Map(event.children.flatMap((child, at) => (child.tag === 'SDATE' || child.tag === 'DATE' ? [[at, null] as const] : []))))
  if (text === '') return undated
  const date = readDateInput(text)
  // Le texte de l'acte, s'il accompagnait une date comprise, reste : c'est la lecture qui est corrigée.
  const kept = childOf(event, 'DATE')?.payload ? phrase : []
  return rebuild(undated, new Map(), [date === undefined ? structure('DATE', undefined, [structure('PHRASE', text)]) : structure('DATE', date, kept)])
}

/** Ce qui situait l'ancien lieu ne vaut plus pour le nouveau. */
const OLD_PLACE = new Set(['MAP', 'EXID', 'TRAN'])

function applyEvent(event: GedcomStructure, input: EventInput, isNew: boolean): GedcomStructure {
  const before = readEvent(event)
  const { tag } = event
  // En premier : les rangs des notes valent pour l'événement tel qu'il a été lu.
  let next = applyNotes(event, input.notes)
  if (needsType(tag) && input.type === '' && (isNew || before.type !== '')) throw new EditError('Donne un nom à cet événement.')
  if (input.type !== before.type) next = setText(next, 'TYPE', input.type)
  if (input.date !== before.date) next = applyDate(next, input.date)
  if (input.place !== before.place) next = setText(next, 'PLAC', input.place, (child) => !OLD_PLACE.has(child.tag))
  if (input.cause !== before.cause) next = setText(next, 'CAUS', input.cause)
  if (tag === 'ADOP' && input.adoption) next = applyAdoption(next, input.adoption)
  if (hasText(tag)) {
    if (input.value !== before.value) next = withPayload(next, input.value)
    if (isNew && !next.payload && next.children.every((child) => child.tag === 'TYPE') && !needsType(tag)) throw new EditError('Cette information est vide.')
    return next
  }
  // La norme : sans date ni lieu, seul « Y » affirme que l'événement a eu lieu.
  const isBare = !childOf(next, 'DATE') && !childOf(next, 'PLAC')
  const wasDated = childOf(event, 'DATE') ?? childOf(event, 'PLAC')
  return isBare && !next.payload && (isNew || wasDated) ? withPayload(next, 'Y') : next
}

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const eventTags = ({ tag }: GedcomStructure): ReadonlySet<string> => (tag === 'INDI' ? INDIVIDUAL_EVENTS : FAMILY_EVENTS)

export function readEditable(record: GedcomStructure): Omit<EditableRecord, 'recordId' | 'revision'> {
  const tags = eventTags(record)
  return {
    names: record.tag === 'INDI' ? readNames(record) : [],
    sex: textOf(record, 'SEX'),
    notes: readNotes(record),
    events: record.children.flatMap((child, at) => (tags.has(child.tag) ? [{ at, input: readEvent(child), citations: readCitations(child) }] : [])),
    citations: readCitations(record),
  }
}

/** L'enregistrement modifié, ou le même s'il n'y a rien à changer. Lève une EditError si la saisie n'est pas valide. */
export function applyEdit(record: GedcomStructure, edit: RecordEdit): GedcomStructure {
  const tags = eventTags(record)
  switch (edit.kind) {
    case 'identity':
      if (record.tag !== 'INDI') throw new EditError('Une union n’a ni nom ni sexe.')
      return applyIdentity(record, edit.names, edit.sex)
    case 'notes':
      return applyNotes(record, edit.notes)
    case 'delete-event': {
      const event = record.children[edit.at]
      if (!event || (!tags.has(event.tag) && event.tag !== 'NO')) throw new EditError('Cet événement n’existe plus.')
      return rebuild(record, new Map([[edit.at, null]]))
    }
    case 'prefer-event': {
      const event = record.children[edit.at]
      if (!event || !tags.has(event.tag)) throw new EditError('Cet événement n’existe plus.')
      const first = record.children.findIndex(({ tag }) => tag === event.tag)
      return first === edit.at ? record : { ...record, children: record.children.toSpliced(edit.at, 1).toSpliced(first, 0, event) }
    }
    case 'citations': {
      const { at, citations } = edit
      if (at === null) return applyCitations(record, citations)
      const event = record.children[at]
      if (!event || !tags.has(event.tag)) throw new EditError('Cet événement n’existe plus.')
      const next = applyCitations(event, citations)
      return next === event ? record : rebuild(record, new Map([[at, next]]))
    }
    case 'event': {
      const { at, event: input } = edit
      if (!tags.has(input.tag)) throw new EditError('Ce type d’événement n’existe pas ici.')
      const family = input.adoption?.family
      const isKnown = record.children.some(({ tag, pointer }) => tag === 'FAMC' && pointer === family)
      if (family && !isKnown && (at === null || readAdoption(record.children[at] ?? record).family !== family)) throw new EditError('La famille adoptive n’est plus celle de cette personne.')
      if (at === null) return rebuild(record, new Map(), [applyEvent(structure(input.tag), input, true)])
      const event = record.children[at]
      if (event?.tag !== input.tag) throw new EditError('Cet événement n’existe plus.')
      const next = applyEvent(event, input, false)
      return next === event ? record : rebuild(record, new Map([[at, next]]))
    }
  }
}

// Lecture d'une demande venue du navigateur.

const LINE_MAX = 10_000
export const TEXT_MAX = 200_000
/** Caractères de contrôle, interdits par la norme. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g

export type Fields = Record<string, unknown>
export const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
export const isRank = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0

export function readText(value: unknown, max = LINE_MAX): string | undefined {
  if (typeof value !== 'string' || value.length > max) return undefined
  return value.replaceAll('\r\n', '\n').replace(CONTROL, '')
}
export const readLine = (value: unknown) => {
  const text = readText(value)
  return text === undefined ? undefined : tidy(text)
}

export function readList<T>(value: unknown, read: (one: Fields, at: number | null) => T | undefined): T[] | undefined {
  if (!Array.isArray(value) || value.length > 1000) return undefined
  const list: T[] = []
  const seen = new Set<number>()
  for (const one of value as unknown[]) {
    if (!isFields(one)) return undefined
    const { at = null } = one
    if (at !== null && (!isRank(at) || seen.has(at))) return undefined
    if (at !== null) seen.add(at)
    const item = read(one, at)
    if (item === undefined) return undefined
    list.push(item)
  }
  return list
}
const readNoteInputs = (value: unknown) =>
  readList(value, ({ text }, at): NoteInput | undefined => {
    const own = readText(text, TEXT_MAX)
    return own === undefined ? undefined : { at, text: own }
  })

function readAdoptionInput(value: unknown): AdoptionInput | undefined {
  if (!isFields(value)) return undefined
  const [family, by] = [readLine(value.family), value.by === '' ? '' as const : ADOPTERS.find((one) => one === value.by)]
  return family === undefined || by === undefined ? undefined : { family, by }
}

/** undefined si la demande n'a pas la bonne forme. */
export function readEdit(value: unknown): RecordEdit | undefined {
  if (!isFields(value)) return undefined
  const { kind, at } = value
  if (kind === 'delete-event' || kind === 'prefer-event') return isRank(at) ? { kind, at } : undefined
  if (kind === 'citations') {
    const citations = readList(value.citations, (one, rank): CitationInput | undefined => {
      const [source, page, quality] = [readLine(one.source), readLine(one.page), readLine(one.quality)]
      return source === undefined || source === '' || page === undefined || quality === undefined ? undefined : { at: rank, source, page, quality }
    })
    return citations && (at === null || isRank(at)) ? { kind, at, citations } : undefined
  }
  if (kind === 'notes') {
    const notes = readNoteInputs(value.notes)
    return notes && { kind, notes }
  }
  if (kind === 'identity') {
    const names = readList(value.names, (one, rank): NameInput | undefined => {
      const [given, surname, nickname, type] = [readLine(one.given), readLine(one.surname), readLine(one.nickname), readLine(one.type)]
      return given === undefined || surname === undefined || nickname === undefined || type === undefined ? undefined : { at: rank, given, surname, nickname, type }
    })
    const sex = readLine(value.sex)
    return names && sex !== undefined ? { kind, names, sex } : undefined
  }
  if (kind !== 'event' || !isFields(value.event) || (at !== null && !isRank(at))) return undefined
  const { event } = value
  const [tag, type, date, place, cause] = [readLine(event.tag), readLine(event.type), readLine(event.date), readLine(event.place), readLine(event.cause)]
  const [text, notes, adoption] = [readText(event.value)?.trim(), readNoteInputs(event.notes), tag === 'ADOP' && event.adoption !== undefined ? readAdoptionInput(event.adoption) : null]
  if (tag === undefined || type === undefined || date === undefined || place === undefined || cause === undefined || text === undefined || !notes || adoption === undefined) return undefined
  return { kind, at, event: { tag, type, value: text, date, place, cause, notes, ...(adoption && { adoption }) } }
}
