import { parseDate } from '../dates/dates.ts'
import { structure } from '../edit/edit.ts'
import { eventLabel, nameTypeLabel, pedigreeLabel, roleLabel } from '../text/labels.ts'
import { nameOf } from '../edit/relatives.ts'
import { htmlText } from '../text/text.ts'
import { LANGUAGES, MIME_TYPES, TRANSLITERATIONS } from './convert551.ts'
import { convertDate551 } from './dates551.ts'
import { childOf, VOID_POINTER, type GedcomStructure } from './model.ts'
import { archivePath, isExternalFile } from './report.ts'
import { SUBSTRUCTURES } from './specification.ts'

// Conversion de la version 7 vers le 5.5.1, d'après la grammaire du document officiel « The GEDCOM Standard, Release 5.5.1 ».
// Ce que le 5.5.1 ne prévoit pas passe dans une note quand une note peut le dire, et chaque changement est compté.

export interface Loss {
  label: string
  count: number
  /** Écrit autrement, le plus souvent dans une note. Sinon l'information n'est pas dans le fichier. */
  isKept: boolean
}

/** Sous-structure donnée par la norme pour ce parent. undefined pour une extension. */
const TYPES = new Map(Object.entries(SUBSTRUCTURES).map(([type, list]) => [type, new Map(list.split(' ').map((item) => {
  const [tag = '', target = tag] = item.split(':')
  return [tag, target] as const
}))]))
const isEvent = (type: string) => {
  const allowed = TYPES.get(type)
  return allowed !== undefined && allowed.has('DATE') && allowed.has('ASSO')
}

const reverse = (table: Readonly<Record<string, string>>) => new Map(Object.entries(table).reverse().map(([from, to]) => [to, from]))
const FORMATS = reverse(MIME_TYPES)
const LANGUAGE_NAMES = reverse(LANGUAGES)
const VARIATIONS = reverse(TRANSLITERATIONS)
/** Variantes phonétiques. Les autres écritures vont dans ROMN. */
const PHONETIC = ['hangul', 'kana']
const AGE_WORDS = ['CHILD', 'INFANT', 'STILLBORN']
const NAME_PIECES = ['NPFX', 'GIVN', 'NICK', 'SPFX', 'SURN', 'NSFX']
const CALENDARS: Readonly<Record<string, readonly string[]>> = {
  GREGORIAN: [], JULIAN: ['@#DJULIAN@'], HEBREW: ['@#DHEBREW@'], FRENCH_R: ['@#DFRENCH R@'], BCE: ['B.C.'],
}
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Date dans la syntaxe du 5.5.1. `note` : texte qui n'y tient pas. */
export function dateTo551(payload = '', phrase?: string): { value?: string; note?: string } {
  const [text, words] = [payload.trim(), phrase === undefined ? '' : oneLine(phrase)]
  if (!text) return words ? { value: `(${words})` } : {}
  // Le texte d'origine d'une date déjà traduite à l'import, « 10 FEB 1699/00 » par exemple.
  if (words && convertDate551(words).payload === text) return { value: words }
  const date = parseDate(text)
  if (!date) return { value: `(${[text, words].filter(Boolean).join(', ')})` }
  const value = text.toUpperCase().split(/\s+/).flatMap((word) => CALENDARS[word] ?? [word]).join(' ')
  if (!words) return { value }
  return date.kind === 'exact' ? { value: `INT ${value} (${words})` } : { value, note: words }
}

/** Le 5.5.1 ne connaît pas les semaines. */
function ageTo551(age: string): string {
  const days = [...age.matchAll(/(\d+)([wd])/g)].reduce((sum, [, count, unit]) => sum + Number(count) * (unit === 'w' ? 7 : 1), 0)
  if (!/\dw/.test(age)) return age
  return [...age.split(' ').filter((part) => !/[wd]$/.test(part)), `${days}d`].join(' ')
}

/** Chemin de fichier, sans l'écriture en adresse que demande la version 7. */
function pathOf(file: string): string {
  if (!isExternalFile(file)) return archivePath(file)
  if (!file.startsWith('file:')) return file
  return archivePath(file.replace(/^file:(\/\/\/(?=[a-z]:))?/i, '').replace(/^\/\/(?=\/)/, ''))
}
const extensionOf = (path: string) => /\.([a-z0-9]{1,5})$/i.exec(path)?.[1]?.toLowerCase()

/** Une structure en toutes lettres, pour une note. */
function describe({ tag, payload, children }: GedcomStructure): string {
  const inside = children.filter((child) => !child.tag.startsWith('_')).map(describe).filter(Boolean).join(', ')
  const value = [payload?.trim(), inside && (payload?.trim() ? `(${inside})` : inside)].filter(Boolean).join(' ')
  return tag === 'PHRASE' || tag === 'DATE' || tag === 'PLAC' || tag === 'NOTE' || !value ? value : `${eventLabel(tag)} : ${value}`
}

type Change = { payload?: string | undefined; pointer?: string | undefined; tag?: string; xref?: string }

/** Endroit où écrire une note : la fiche ou l'événement en cours. */
interface Host {
  notes: GedcomStructure[]
}

class Converter {
  readonly losses = new Map<string, Loss>()
  /** Notes qui citent une source : en 5.5.1, il leur faut leur propre enregistrement. */
  readonly added: GedcomStructure[] = []
  private readonly byId: ReadonlyMap<string, GedcomStructure>

  constructor(records: readonly GedcomStructure[]) {
    this.byId = new Map(records.flatMap((record) => (record.xref === undefined ? [] : [[record.xref, record] as const])))
  }

  private lose(label: string, isKept = false): void {
    const known = this.losses.get(label)
    if (known) known.count++
    else this.losses.set(label, { label, count: 1, isKept })
  }

  /** Écrit un texte dans une note, avec les sources qui l'appuient. */
  private note(host: Host, text: string, sources: readonly GedcomStructure[] = []): void {
    if (!text) return
    if (sources.length === 0) host.notes.push(structure('NOTE', text))
    else host.notes.push({ ...structure('NOTE'), pointer: this.addNote(text, sources) })
  }
  addRecord(tag: string, payload: string | undefined, children: GedcomStructure[]): GedcomStructure {
    let number = this.added.length + 1
    while (this.byId.has(`@${tag}_${number}@`)) number++
    const record: GedcomStructure = { ...structure(tag, payload, children), xref: `@${tag}_${number}@` }
    this.added.push(record)
    return record
  }
  private addNote(text: string, sources: readonly GedcomStructure[]): string {
    const record = this.addRecord('NOTE', text, [])
    record.children = sources.flatMap((source) => this.convert(source, 'SOUR', 'NOTE', { notes: [] }))
    return record.xref!
  }

  record(record: GedcomStructure): GedcomStructure {
    const type = TYPES.get('')?.get(record.tag)
    if (type === undefined) return record
    if (record.tag === 'HEAD') return this.head(record)
    if (record.tag === 'SNOTE') return { ...this.convertText(record, 'record-SNOTE'), tag: 'NOTE' }
    return { ...record, children: this.children(record, type) }
  }

  private head(head: GedcomStructure): GedcomStructure {
    const children = this.children(head, 'HEAD')
    return { ...head, children: children.flatMap((child) => (child.tag === 'GEDC'
      ? [structure('GEDC', undefined, [structure('VERS', '5.5.1'), structure('FORM', 'LINEAGE-LINKED')]), structure('CHAR', 'UTF-8')]
      : [child])) }
  }

  /** Sous-structures converties. Une structure qui admet des notes reçoit celles de la conversion, sinon elles vont dans `host`. */
  private children(parent: GedcomStructure, type: string, host: Host = { notes: [] }): GedcomStructure[] {
    const isHost = TYPES.get(type)?.has('NOTE') === true && type !== 'HEAD'
    const target: Host = isHost ? { notes: [] } : host
    const children = parent.children.flatMap((child) => {
      const childType = TYPES.get(type)?.get(child.tag)
      // Une extension, ou une ligne hors norme : gardée telle quelle.
      return childType === undefined ? [child] : this.convert(child, childType, type, target)
    })
    return isHost ? [...children, ...target.notes] : children
  }

  /** Note ou texte : ni langue, ni traduction, ni mise en forme en 5.5.1. */
  private convertText(one: GedcomStructure, type: string): GedcomStructure {
    const plain = ({ payload = '', children }: GedcomStructure) => {
      if (children.some(({ tag }) => tag === 'LANG')) this.lose('Langue d’un texte')
      if (!children.some(({ tag, payload: mime }) => tag === 'MIME' && mime === 'text/html')) return payload
      this.lose('Mise en forme d’une note')
      return htmlText(payload)
    }
    const translations = one.children.filter(({ tag }) => tag === 'TRAN')
    if (translations.length > 0) this.lose('Traduction d’une note, écrite à la suite', true)
    const text = [one, ...translations].map(plain).join('\n\n')
    const rest = one.children.filter(({ tag }) => !['LANG', 'MIME', 'TRAN'].includes(tag))
    const host: Host = { notes: [] }
    const children = this.children({ ...one, children: rest }, type, host)
    const extra = host.notes.map(({ payload }) => payload).filter(Boolean)
    return { ...one, ...(one.pointer === undefined && { payload: [text, ...extra].join('\n') }), children }
  }

  private convert(one: GedcomStructure, type: string, parentType: string, host: Host): GedcomStructure[] {
    const { tag, payload, pointer } = one
    const convert = (change: Change = {}, from = one): GedcomStructure[] => [clean({ ...one, ...change, children: this.children(from, type, host) })]
    /** Valeur d'une liste, avec le texte qui la précise. */
    const withPhrase = (value: string | undefined, label: string): GedcomStructure[] => {
      const phrase = childOf(one, 'PHRASE')?.payload
      const isWord = (payload === 'OTHER' || !payload) && phrase !== undefined
      if (phrase !== undefined && !isWord) {
        this.lose('Précision sur une valeur, écrite dans une note', true)
        this.note(host, `${label} : ${phrase}`)
      }
      return convert({ payload: isWord ? oneLine(phrase) : value }, without(one, ['PHRASE']))
    }

    switch (tag) {
      case 'NOTE': {
        const sources = one.children.filter((child) => child.tag === 'SOUR')
        if (sources.length === 0) return [this.convertText(one, type)]
        const { payload: text = '', children } = this.convertText(without(one, ['SOUR']), type)
        return [clean({ ...one, payload: undefined, pointer: this.addNote(text, sources), children })]
      }
      case 'SNOTE':
        return pointer === VOID_POINTER ? [] : [{ ...one, tag: 'NOTE' }]
      case 'TEXT':
        return [this.convertText(one, type)]
      case 'LANG':
        if (type !== 'HEAD-LANG' && type !== 'SUBM-LANG') break
        return convert({ payload: capital(LANGUAGE_NAMES.get(payload ?? '') ?? LANGUAGE_NAMES.get(payload?.split('-')[0] ?? '') ?? payload ?? '') })
      case 'DATE':
        return this.date(one, type, host)
      case 'AGE': {
        const phrase = childOf(one, 'PHRASE')?.payload
        const word = AGE_WORDS.find((known) => known === phrase?.trim().toUpperCase())
        if (word) return convert({ payload: word }, without(one, ['PHRASE']))
        if (phrase) {
          this.lose('Précision sur un âge, écrite dans une note', true)
          this.note(host, `Âge : ${phrase}`)
        }
        return payload ? convert({ payload: ageTo551(payload) }, without(one, ['PHRASE'])) : []
      }
      case 'HUSB':
      case 'WIFE':
      case 'CHIL':
      case 'FAMC':
      case 'FAMS':
      case 'ALIA':
      case 'SUBM':
      case 'ANCI':
      case 'DESI': {
        const phrase = childOf(one, 'PHRASE')?.payload
        if (phrase) {
          this.lose('Précision sur un lien de famille, écrite dans une note', true)
          this.note(host, `${{ HUSB: 'Conjoint', WIFE: 'Conjointe', CHIL: 'Enfant', ALIA: 'Peut-être la même personne' }[tag as 'HUSB'] ?? 'Famille'} : ${phrase}`)
        }
        if (pointer === VOID_POINTER) {
          one.children.filter((child) => child.tag === 'NOTE').forEach((child) => this.note(host, child.payload ?? ''))
          return []
        }
        const kept = convert({}, without(one, ['PHRASE']))
        // Un époux dans un événement n'est là que pour son âge.
        return pointer === undefined && kept[0]!.children.length === 0 ? [] : kept
      }
      case 'ASSO':
        return this.associate(one, parentType, host)
      case 'NO':
        this.lose('Événement qui n’a pas eu lieu, écrit dans une note', true)
        this.note(host, [`N’a pas eu lieu : ${eventLabel(payload ?? '')}`, ...one.children.filter((child) => child.tag !== 'SOUR').map(describe)].filter(Boolean).join('\n'), one.children.filter((child) => child.tag === 'SOUR'))
        return []
      case 'EXID':
        return this.identifier(one, parentType, host)
      case 'UID':
        this.lose('Identifiant unique, gardé dans une ligne « _UID »', true)
        return [{ ...one, tag: '_UID' }]
      case 'TRAN':
        return this.translation(one, parentType, host)
      case 'SEX':
        if (payload !== 'X') break
        this.lose('Sexe « autre », écrit « inconnu »')
        return convert({ payload: 'U' })
      case 'RESN': {
        const values = (payload ?? '').toUpperCase().split(',').map((value) => value.trim()).filter(Boolean)
        const kept = ['CONFIDENTIAL', 'PRIVACY', 'LOCKED'].find((value) => values.includes(value))
        if (parentType === 'record-OBJE' || !kept || values.length > 1) this.lose('Restriction d’accès')
        return parentType === 'record-OBJE' || !kept ? [] : convert({ payload: kept.toLowerCase() })
      }
      case 'PEDI': {
        if (payload !== 'OTHER') return withPhrase(payload?.toLowerCase(), 'Filiation')
        this.lose('Filiation hors de la liste du 5.5.1, écrite dans une note', true)
        this.note(host, `Filiation : ${childOf(one, 'PHRASE')?.payload ?? pedigreeLabel(payload)}`)
        return []
      }
      case 'STAT':
        return type === 'FAMC-STAT' ? withPhrase(payload?.toLowerCase(), 'Filiation') : convert({ payload: payload?.replace('DNS_CAN', 'DNS/CAN').replace('PRE_1970', 'PRE-1970') })
      case 'ADOP':
        return type === 'FAMC-ADOP' ? withPhrase(payload, 'Adoption') : convert()
      case 'TYPE':
        return type === 'NAME-TYPE' ? withPhrase(payload?.toLowerCase(), nameTypeLabel(payload)) : convert()
      case 'MEDI':
        return withPhrase(payload?.toLowerCase(), 'Support').map((medium) => (parentType === 'FORM' ? { ...medium, tag: 'TYPE' } : medium))
      case 'EVEN': {
        if (type !== 'SOUR-EVEN') return convert()
        const phrase = childOf(one, 'PHRASE')?.payload
        if (phrase) this.note(host, `Événement cité : ${phrase}`)
        return convert({}, without(one, ['PHRASE']))
      }
      case 'ROLE': {
        if (['CHIL', 'HUSB', 'WIFE', 'MOTH', 'FATH', 'SPOU'].includes(payload ?? '') && one.children.length === 0) return convert()
        return [{ ...one, payload: `(${roleLabel(payload ?? '', childOf(one, 'PHRASE')?.payload)})`, children: [] }]
      }
      case 'FACT':
        return convert({ tag: type === 'FAM-FACT' ? 'EVEN' : tag })
      case 'NCHI': {
        if (type !== 'FAM-NCHI' || one.children.length === 0) return convert()
        this.lose('Détails du nombre d’enfants d’un couple, écrits dans une note', true)
        this.note(host, describe(one))
        return [{ ...one, children: [] }]
      }
      case 'RESI': {
        if (!payload) return convert()
        this.lose('Texte d’une résidence, écrit dans une note', true)
        const children = [...one.children, structure('NOTE', payload)]
        return convert({ payload: undefined }, { ...one, children })
      }
      case 'INIL':
        return convert({ tag: 'WAC' })
      case 'NAME':
        return type === 'INDI-NAME' ? convert({}, { ...one, children: joinPieces(one.children) }) : convert()
      case 'PLAC': {
        const isBare = type === 'PLAC' && !isEvent(parentType)
        return isBare && one.children.length > 0 ? [{ ...one, children: [] }] : convert()
      }
      case 'OBJE': {
        if (childOf(one, 'CROP')) this.lose('Recadrage d’une image')
        const title = childOf(one, 'TITL')?.payload
        if (title && title !== this.titleOf(pointer)) {
          this.lose('Titre d’image propre à une fiche, écrit dans une note', true)
          this.note(host, `Image : ${title}`)
        }
        return pointer === VOID_POINTER ? [] : [{ ...one, children: one.children.filter((child) => child.tag.startsWith('_')) }]
      }
      case 'FILE': {
        const path = pathOf(payload ?? '')
        const children = this.children(one, type, host)
        const form = children.find((child) => child.tag === 'FORM') ?? structure('FORM')
        const format = FORMATS.get(form.payload ?? '') ?? extensionOf(path) ?? form.payload?.split('/').at(-1) ?? 'bin'
        return [{ ...one, payload: path, children: [{ ...form, payload: format }, ...children.filter((child) => child.tag !== 'FORM')] }]
      }
      case 'REPO':
        return pointer === VOID_POINTER ? convert({ pointer: undefined }) : convert()
      case 'SOUR':
        return type === 'SOUR' && pointer === VOID_POINTER ? this.describedSource(one) : convert()
      case 'REFN':
        if (parentType !== 'record-SUBM') break
        this.lose('Identifiant, écrit dans une note', true)
        this.note(host, `Référence : ${describe({ ...one, tag: 'PHRASE' })}`)
        return []
    }

    const gone = GONE[tag]
    if (!gone || type === 'HEAD-LANG') return convert()
    this.lose(gone)
    return []
  }

  private titleOf(pointer: string | undefined): string | undefined {
    const file = childOf(this.byId.get(pointer ?? '') ?? structure('OBJE'), 'FILE')
    return file && childOf(file, 'TITL')?.payload
  }

  private date(one: GedcomStructure, type: string, host: Host): GedcomStructure[] {
    if (type === 'DATE-exact' || type === 'HEAD-DATE') return [one]
    const { value, note } = dateTo551(one.payload, childOf(one, 'PHRASE')?.payload)
    const time = childOf(one, 'TIME')?.payload
    if (note) {
      this.lose('Texte qui accompagne une date, écrit dans une note', true)
      this.note(host, `Date : ${note}`)
    }
    if (time) {
      this.lose('Heure d’un événement, écrite dans une note', true)
      this.note(host, `Heure : ${time}`)
    }
    return value === undefined ? [] : [{ ...one, payload: value, children: one.children.filter((child) => child.tag.startsWith('_')) }]
  }

  /** Le 5.5.1 n'accepte un témoin ou un parrain que sur une fiche, jamais dans un événement. */
  private associate(one: GedcomStructure, parentType: string, host: Host): GedcomStructure[] {
    const role = childOf(one, 'ROLE')
    const words = role && childOf(role, 'PHRASE')?.payload
    const label = role ? roleLabel(role.payload ?? '', words) : 'Associé'
    const phrase = childOf(one, 'PHRASE')?.payload
    const person = one.pointer === undefined ? undefined : this.byId.get(one.pointer)
    if (parentType === 'record-INDI' && person?.tag === 'INDI') {
      if (phrase) {
        this.lose('Précision sur un proche cité, écrite dans une note', true)
      }
      const rest = without(one, ['ROLE', 'PHRASE'])
      const children = this.children(phrase ? { ...rest, children: [...rest.children, structure('NOTE', phrase)] } : rest, 'ASSO')
      return [{ ...one, children: [structure('RELA', label), ...children] }]
    }
    this.lose('Témoin, parrain ou proche cité dans un événement, écrit dans une note', true)
    const name = [person?.tag === 'INDI' ? nameOf(person) : undefined, phrase].filter(Boolean).join(', ')
    const notes = one.children.flatMap((child) => {
      const text = child.tag === 'NOTE' ? this.convertText(without(child, ['SOUR']), 'NOTE').payload : child.tag === 'SNOTE' ? this.byId.get(child.pointer ?? '')?.payload : undefined
      return text ? [text] : []
    })
    const lines = [`${label} : ${name || 'nom non précisé'}`, ...notes]
    this.note(host, lines.join('\n'), one.children.filter((child) => child.tag === 'SOUR'))
    return []
  }

  private identifier(one: GedcomStructure, parentType: string, host: Host): GedcomStructure[] {
    const type = childOf(one, 'TYPE')?.payload ?? ''
    const [, tag, owner] = /^https:\/\/gedcom\.io\/terms\/v7\/(AFN|RFN|RIN)(?:#(.*))?$/.exec(type) ?? []
    const isAllowed = tag !== undefined && (parentType === 'record-INDI' || (tag === 'RIN' && parentType.startsWith('record-')))
    if (isAllowed) return [structure(tag, tag === 'RFN' && owner ? `${decodeURI(owner)}:${one.payload ?? ''}` : one.payload)]
    if (['record-INDI', 'record-FAM', 'record-SOUR', 'record-REPO', 'record-OBJE', 'record-SNOTE'].includes(parentType)) {
      this.lose('Identifiant d’un autre site, écrit comme une référence', true)
      return [structure('REFN', one.payload, type ? [structure('TYPE', type)] : [])]
    }
    this.lose('Identifiant, écrit dans une note', true)
    this.note(host, `Identifiant : ${[one.payload, type].filter(Boolean).join(', ')}`)
    return []
  }

  /** Autre écriture d'un nom ou d'un lieu. */
  private translation(one: GedcomStructure, parentType: string, host: Host): GedcomStructure[] {
    if (parentType === 'FILE') {
      this.lose('Autre version d’une image')
      return []
    }
    const language = childOf(one, 'LANG')?.payload ?? ''
    const variation = VARIATIONS.get(language)
    if (!variation) this.lose('Langue d’un nom traduit, écrite en clair', true)
    const pieces = this.children({ ...one, children: joinPieces(without(one, ['LANG']).children) }, 'NAME-TRAN', host)
    return [{ ...one, tag: PHONETIC.includes(variation ?? '') ? 'FONE' : 'ROMN', children: [structure('TYPE', variation ?? (language || 'und')), ...pieces] }]
  }

  /** Une source décrite sur place : son texte prend la place du lien. */
  private describedSource(one: GedcomStructure): GedcomStructure[] {
    const page = childOf(one, 'PAGE')?.payload
    const data = childOf(one, 'DATA')
    const date = data && childOf(data, 'DATE')
    const event = childOf(one, 'EVEN')
    const rest = [
      ...one.children.filter(({ tag }) => !['PAGE', 'DATA', 'EVEN'].includes(tag)),
      ...(data ? data.children.filter((child) => child.tag !== 'DATE') : []),
      ...(date ? [structure('NOTE', `Date : ${describe(date)}`)] : []),
      ...(event ? [structure('NOTE', `Événement cité : ${eventLabel(event.payload ?? '')}`)] : []),
    ]
    const texts = rest.filter(({ tag }) => tag === 'TEXT').map((text) => this.convertText(text, 'TEXT'))
    const others = this.children({ ...one, children: rest.filter(({ tag }) => tag !== 'TEXT') }, 'SOUR')
    return [clean({ ...one, pointer: undefined, payload: page ?? 'Source non précisée', children: [...texts, ...others] })]
  }
}

/** Lignes sans équivalent, avec leur nom dans la liste des pertes. */
const GONE: Readonly<Record<string, string>> = {
  CREA: 'Date de création d’une fiche', SDATE: 'Date de tri', LANG: 'Langue d’un texte', SCHMA: 'Adresse d’une extension',
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const without = (one: GedcomStructure, tags: readonly string[]): GedcomStructure => ({ ...one, children: one.children.filter(({ tag }) => !tags.includes(tag)) })
/** Retire les champs vides laissés par un remplacement. */
function clean({ payload, pointer, ...rest }: Change & Pick<GedcomStructure, 'tag' | 'children' | 'line' | 'lineCount'>): GedcomStructure {
  return { ...rest, ...(payload !== undefined && { payload }), ...(pointer !== undefined && { pointer }) }
}

/** Plusieurs prénoms ou noms sur des lignes séparées tiennent sur une seule, avec des virgules. */
function joinPieces(children: readonly GedcomStructure[]): GedcomStructure[] {
  const done = new Set<string>()
  return children.flatMap((child) => {
    if (!NAME_PIECES.includes(child.tag)) return [child]
    if (done.has(child.tag)) return []
    done.add(child.tag)
    const values = children.filter(({ tag }) => tag === child.tag)
    return [values.length === 1 ? child : { ...child, payload: values.map(({ payload }) => payload ?? '').filter(Boolean).join(', ') }]
  })
}

/** Convertit des enregistrements de la version 7, de HEAD à TRLR. Les originaux ne changent pas. */
export function convertTo551(records: readonly GedcomStructure[]): { records: GedcomStructure[]; losses: Loss[] } {
  const converter = new Converter(records)
  const converted = records.map((record) => converter.record(record))
  const [head] = converted
  // L'en-tête doit nommer l'auteur du fichier.
  if (head?.tag === 'HEAD' && !childOf(head, 'SUBM')) {
    const author = converted.find(({ tag, xref }) => tag === 'SUBM' && xref !== undefined)?.xref ?? converter.addRecord('SUBM', undefined, [structure('NAME', 'Auteur non précisé')]).xref!
    head.children = [...head.children, { ...structure('SUBM'), pointer: author }]
  }
  const end = converted.at(-1)?.tag === 'TRLR' ? converted.length - 1 : converted.length
  const losses = [...converter.losses.values()].sort((a, b) => Number(a.isKept) - Number(b.isKept) || b.count - a.count)
  return { records: [...converted.slice(0, end), ...converter.added, ...converted.slice(end)], losses }
}
