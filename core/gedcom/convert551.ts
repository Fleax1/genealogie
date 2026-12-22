import { convertDate551 } from './dates551.ts'
import { childOf, VOID_POINTER, type GedcomDataset, type GedcomStructure } from './model.ts'

// Conversion du 5.5.1 vers la version 7, selon https://gedcom.io/migrate/.
// Ce qui n'a pas d'équivalent garde son tag et ressort dans les tags inconnus.

const NAME_TYPES = 'AKA BIRTH IMMIGRANT MAIDEN MARRIED PROFESSIONAL OTHER'.split(' ')
const PEDIGREES = 'ADOPTED BIRTH FOSTER SEALING OTHER'.split(' ')
const MEDIA_TYPES =
  'AUDIO BOOK CARD ELECTRONIC FICHE FILM MAGAZINE MANUSCRIPT MAP NEWSPAPER PHOTO TOMBSTONE VIDEO OTHER'.split(' ')
const NAME_PIECES = 'NPFX GIVN NICK SPFX SURN NSFX'.split(' ')
const DATE_PARENTS_KEPT = ['HEAD']

const ROLES: Record<string, string> = {
  chil: 'CHIL', child: 'CHIL', enfant: 'CHIL',
  fath: 'FATH', father: 'FATH', père: 'FATH',
  moth: 'MOTH', mother: 'MOTH', mère: 'MOTH',
  husb: 'HUSB', husband: 'HUSB', époux: 'HUSB',
  wife: 'WIFE', épouse: 'WIFE',
  spou: 'SPOU', spouse: 'SPOU', conjoint: 'SPOU',
  witness: 'WITN', témoin: 'WITN', temoin: 'WITN',
  godparent: 'GODP', godfather: 'GODP', godmother: 'GODP', parrain: 'GODP', marraine: 'GODP',
  friend: 'FRIEND', ami: 'FRIEND', amie: 'FRIEND',
  neighbor: 'NGHBR', neighbour: 'NGHBR', voisin: 'NGHBR', voisine: 'NGHBR',
  parent: 'PARENT', officiant: 'OFFICIATOR', 'plusieurs rôles': 'MULTIPLE',
  'parrain ou marraine': 'GODP', 'ami ou amie': 'FRIEND', 'voisin ou voisine': 'NGHBR', 'prêtre ou pasteur': 'CLERGY',
  priest: 'CLERGY', clergy: 'CLERGY', prêtre: 'CLERGY', curé: 'CLERGY',
}

export const MIME_TYPES: Record<string, string> = {
  bmp: 'image/bmp', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  tif: 'image/tiff', tiff: 'image/tiff', webp: 'image/webp', pcx: 'image/vnd.zbrush.pcx',
  ole: 'application/ole', pdf: 'application/pdf', wav: 'audio/wav', mp3: 'audio/mpeg',
  mp4: 'video/mp4', txt: 'text/plain',
}

export const LANGUAGES: Record<string, string> = {
  afrikaans: 'af', albanian: 'sq', 'anglo-saxon': 'ang', arabic: 'ar', armenian: 'hy', belorusian: 'be',
  bulgarian: 'bg', catalan: 'ca', catalan_spn: 'ca', czech: 'cs', danish: 'da', dutch: 'nl', english: 'en',
  esperanto: 'eo', estonian: 'et', faroese: 'fo', finnish: 'fi', french: 'fr', français: 'fr', georgian: 'ka',
  german: 'de', greek: 'el', hebrew: 'he', hungarian: 'hu', icelandic: 'is', italian: 'it', japanese: 'ja',
  korean: 'ko', latvian: 'lv', lithuanian: 'lt', macedonian: 'mk', mandrin: 'cmn', norwegian: 'no',
  polish: 'pl', portuguese: 'pt', romanian: 'ro', russian: 'ru', serb: 'sr', serbo_croa: 'sh', slovak: 'sk',
  slovene: 'sl', spanish: 'es', swedish: 'sv', turkish: 'tr', ukrainian: 'uk', vietnamese: 'vi',
  wendic: 'wen', yiddish: 'yi',
}

export const TRANSLITERATIONS: Record<string, string> = {
  hangul: 'ko-hang', kana: 'ja-hrkt', pinyin: 'und-Latn-pinyin', romaji: 'ja-Latn', wadegiles: 'zh-Latn-wadegile',
}

const EVENT_AGE_WORDS: Record<string, string> = { CHILD: '< 8y', INFANT: '< 1y', STILLBORN: '0y' }

const created = (tag: string, line: number, payload?: string): GedcomStructure => ({
  tag,
  ...(payload !== undefined && { payload }),
  children: [],
  line,
  lineCount: 0,
})

function remember(structure: GedcomStructure): void {
  structure.original ??= [structure.tag, structure.payload ?? structure.pointer]
    .filter((part) => part !== undefined)
    .join(' ')
}

function setPayload(structure: GedcomStructure, payload: string | undefined): void {
  if (structure.payload === payload) return
  remember(structure)
  if (payload === undefined) delete structure.payload
  else structure.payload = payload
}

function rename(structure: GedcomStructure, tag: string): void {
  remember(structure)
  structure.tag = tag
}

function addPhrase(structure: GedcomStructure, phrase: string): void {
  if (!childOf(structure, 'PHRASE')) structure.children.unshift(created('PHRASE', structure.line, phrase))
}

/** Valeur d'une liste fermée. Une valeur hors liste devient OTHER, avec son texte en PHRASE. */
function toEnum(structure: GedcomStructure, allowed: readonly string[]): void {
  const text = structure.payload?.trim()
  if (!text) return
  const value = text.toUpperCase()
  if (allowed.includes(value)) return setPayload(structure, value)
  setPayload(structure, 'OTHER')
  addPhrase(structure, text)
}

function toRole(structure: GedcomStructure): void {
  const text = structure.payload?.trim().replace(/^\((.*)\)$/, '$1')
  if (!text) return
  const role = ROLES[text.toLowerCase()] ?? 'OTHER'
  setPayload(structure, role)
  // « parrain » et « marraine » donnent le même rôle : le mot d'origine reste utile.
  if (role !== text.toUpperCase()) addPhrase(structure, text)
}

/** Chemin de fichier local en URI, comme le demande la version 7. */
function toFileUri(path: string): string {
  if (/^[a-z][a-z0-9+.-]+:/i.test(path)) return path
  const slashed = encodeURI(path.replaceAll('\\', '/')).replaceAll('#', '%23').replaceAll('?', '%3F')
  if (/^[a-z]:\//i.test(slashed)) return `file:///${slashed}`
  if (slashed.startsWith('//')) return `file:${slashed}`
  return slashed.startsWith('/') ? `file://${slashed}` : slashed
}

const isPresent = <T>(value: T | undefined): value is T => value !== undefined

class Converter {
  private readonly records: GedcomStructure[]
  private readonly added: GedcomStructure[] = []
  private readonly usedXrefs: Set<string>
  private readonly software: string
  absorbedLines = 0

  constructor(records: GedcomStructure[], software: string) {
    this.records = records
    this.software = software
    this.usedXrefs = new Set(records.map((record) => record.xref).filter(isPresent))
  }

  run(): void {
    for (const record of this.records) {
      if (record.tag === 'NOTE') rename(record, 'SNOTE')
      if (record.tag === 'OBJE') this.normalizeMedia(record)
      this.convertChildren(record)
    }
    const trailer = this.records.at(-1)?.tag === 'TRLR' ? this.records.length - 1 : this.records.length
    this.records.splice(trailer, 0, ...this.added)
  }

  private addRecord(tag: string, line: number, children: GedcomStructure[]): string {
    let number = 1
    while (this.usedXrefs.has(`@${tag}_${number}@`)) number++
    const xref = `@${tag}_${number}@`
    this.usedXrefs.add(xref)
    this.added.push({ ...created(tag, line), xref, children })
    return xref
  }

  private convertChildren(parent: GedcomStructure): void {
    if (parent.tag === 'HEAD') this.absorbHeader(parent)
    if (parent.tag === 'NAME') this.splitNamePieces(parent)
    for (const child of parent.children) {
      // Le contenu d'une extension n'est défini que par son auteur : il reste tel quel.
      if (child.tag.startsWith('_')) continue
      this.convert(child, parent)
      this.convertChildren(child)
    }
  }

  /** L'encodage et la forme sont déjà lus, et la version 7 n'a plus de place pour eux. */
  private absorbHeader(head: GedcomStructure): void {
    const absorb = (parent: GedcomStructure | undefined, tag: string, nested: string[]) => {
      if (!parent) return
      parent.children = parent.children.filter((child) => {
        const isSimple = child.children.every(
          (item) => nested.includes(item.tag) && item.children.length === 0,
        )
        if (child.tag !== tag || !isSimple) return true
        this.absorbedLines += [child, ...child.children].reduce((sum, item) => sum + item.lineCount, 0)
        return false
      })
    }
    absorb(head, 'CHAR', ['VERS'])
    const gedc = childOf(head, 'GEDC')
    absorb(gedc, 'FORM', ['VERS'])
    const version = gedc && childOf(gedc, 'VERS')
    if (version) setPayload(version, '7.0')
  }

  private convert(structure: GedcomStructure, parent: GedcomStructure): void {
    const { tag, payload } = structure
    switch (tag) {
      case 'NOTE':
        if (structure.pointer) rename(structure, 'SNOTE')
        break
      case 'OBJE':
        if (!structure.pointer) this.extractMedia(structure)
        break
      case 'SOUR':
        if (!structure.pointer && parent.tag !== 'HEAD') this.extractSource(structure)
        break
      case 'REPO':
        if (!structure.pointer && payload === undefined) structure.pointer = VOID_POINTER
        break
      case 'ROMN':
      case 'FONE':
        this.convertTranslation(structure)
        break
      case 'AFN':
      case 'RFN':
      case 'RIN':
        this.convertIdentifier(structure)
        break
      case 'RELA':
        rename(structure, 'ROLE')
        toRole(structure)
        break
      case 'ROLE':
        toRole(structure)
        break
      case 'WAC':
        rename(structure, 'INIL')
        break
      case 'ALIA':
        // Beaucoup de logiciels y mettent un autre nom, au lieu d'un lien vers un individu.
        if (payload !== undefined) {
          rename(structure, 'NAME')
          structure.children.unshift(created('TYPE', structure.line, 'AKA'))
        }
        break
      case 'TYPE':
        if (parent.tag === 'NAME') toEnum(structure, NAME_TYPES)
        break
      case 'PEDI':
        toEnum(structure, PEDIGREES)
        break
      case 'MEDI':
        toEnum(structure, MEDIA_TYPES)
        break
      case 'RESN':
        setPayload(structure, payload?.toUpperCase())
        break
      case 'STAT':
        setPayload(structure, payload?.trim().toUpperCase().replace('DNS/CAN', 'DNS_CAN').replace('PRE-1970', 'PRE_1970'))
        break
      case 'SEX': {
        const letter = payload?.trim().charAt(0).toUpperCase() ?? ''
        if (letter) setPayload(structure, 'MFX'.includes(letter) ? letter : 'U')
        break
      }
      case 'LANG':
        if (payload !== undefined && !/^[a-z]{2,3}(-|$)/.test(payload)) {
          setPayload(structure, LANGUAGES[payload.trim().toLowerCase()] ?? 'und')
        }
        break
      case 'AGE':
        this.convertAge(structure)
        break
      case 'DATE':
        if (payload !== undefined && !DATE_PARENTS_KEPT.includes(parent.tag)) {
          const date = convertDate551(payload)
          setPayload(structure, date.payload)
          if (date.phrase !== undefined) addPhrase(structure, date.phrase)
        }
        break
    }
  }

  private convertAge(structure: GedcomStructure): void {
    const text = structure.payload?.trim()
    if (!text) return
    const word = EVENT_AGE_WORDS[text.toUpperCase()]
    const age = word ?? text.toLowerCase().replace(/^([<>])\s*/, '$1 ')
    if (word || !/^([<>] )?\d+[ymwd]( \d+[ymwd])*$/.test(age)) {
      setPayload(structure, word)
      addPhrase(structure, text)
    } else {
      setPayload(structure, age)
    }
  }

  private convertTranslation(structure: GedcomStructure): void {
    rename(structure, 'TRAN')
    const type = childOf(structure, 'TYPE')
    if (!type) {
      structure.children.unshift(created('LANG', structure.line, 'und'))
      return
    }
    rename(type, 'LANG')
    type.payload = TRANSLITERATIONS[type.payload?.trim().toLowerCase() ?? ''] ?? 'und'
  }

  private convertIdentifier(structure: GedcomStructure): void {
    const { tag, payload = '' } = structure
    rename(structure, 'EXID')
    const [, registry, id] = (tag === 'RFN' && /^([^:]+):(.*)$/s.exec(payload)) || []
    const suffix = tag === 'AFN' ? undefined : tag === 'RIN' ? this.software : registry
    if (id !== undefined) structure.payload = id
    const type = `https://gedcom.io/terms/v7/${tag}${suffix ? `#${encodeURI(suffix)}` : ''}`
    structure.children.push(created('TYPE', structure.line, type))
  }

  private splitNamePieces(name: GedcomStructure): void {
    const full = name.payload ?? ''
    name.children = name.children.flatMap((piece) => {
      if (!NAME_PIECES.includes(piece.tag) || !piece.payload?.includes(',')) return [piece]
      const parts = piece.payload.split(',').map((part) => part.trim()).filter(Boolean)
      const separate =
        parts.some((part) => part.includes(' ')) || parts.filter((part) => full.includes(part)).length === 1
      if (!separate) {
        setPayload(piece, parts.join(' '))
        return [piece]
      }
      const [first, ...others] = parts
      setPayload(piece, first)
      return [piece, ...others.map((part) => created(piece.tag, piece.line, part))]
    })
  }

  /** En 5.5, FORM et TITL sont à côté de FILE. En version 7, ils sont dessous. */
  private normalizeMedia(media: GedcomStructure): void {
    const files = media.children.filter((child) => child.tag === 'FILE')
    for (const tag of ['FORM', 'TITL']) {
      const shared = childOf(media, tag)
      if (!shared || files.length === 0) continue
      const receivers = files.filter((file) => !childOf(file, tag))
      if (receivers.length === 0) continue
      media.children = media.children.filter((child) => child !== shared)
      receivers.forEach((file, index) =>
        file.children.push(index === 0 ? shared : structuredCopy(shared)),
      )
    }
    for (const file of files) {
      if (file.payload !== undefined) setPayload(file, toFileUri(file.payload))
      const form = childOf(file, 'FORM')
      if (!form) continue
      const type = childOf(form, 'TYPE')
      if (type) rename(type, 'MEDI')
      const format = form.payload?.trim().toLowerCase().replace(/^\./, '')
      if (format && !format.includes('/')) {
        setPayload(form, MIME_TYPES[format] ?? 'application/octet-stream')
      }
    }
  }

  private extractMedia(link: GedcomStructure): void {
    if (link.children.length === 0) {
      link.pointer = VOID_POINTER
      return
    }
    remember(link)
    const content = created('OBJE', link.line)
    content.children = link.children
    this.normalizeMedia(content)
    this.convertChildren(content)
    link.children = []
    link.pointer = this.addRecord('OBJE', link.line, content.children)
  }

  private extractSource(citation: GedcomStructure): void {
    const title = citation.payload
    const texts = citation.children.filter((child) => child.tag === 'TEXT')
    if (title !== undefined) {
      setPayload(citation, undefined)
      const record = [created('TITL', citation.line, title), ...texts.splice(0, 1)]
      citation.children = citation.children.filter((child) => !record.includes(child))
      citation.pointer = this.addRecord('SOUR', citation.line, record)
    } else {
      citation.pointer = VOID_POINTER
    }
    // Une source n'a qu'un texte : les suivants restent dans la citation.
    if (texts.length === 0) return
    citation.children = citation.children.filter((child) => !texts.includes(child))
    let data = childOf(citation, 'DATA')
    if (!data) citation.children.push((data = created('DATA', citation.line)))
    data.children.push(...texts)
  }
}

function structuredCopy(structure: GedcomStructure): GedcomStructure {
  return { ...structure, lineCount: 0, children: structure.children.map(structuredCopy) }
}

/** Convertit sur place un jeu de données 5.5.1. Aucune ligne n'est perdue : voir `original`. */
export function convertFrom551(dataset: GedcomDataset): void {
  const converter = new Converter(dataset.records, dataset.source.id ?? '')
  converter.run()
  dataset.absorbedLines += converter.absorbedLines
}
