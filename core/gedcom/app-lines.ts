import { LINK_TAG, REGISTER_TAG, VIEW_TAG } from '../edit/acts.ts'
import { structure } from '../edit/edit.ts'
import { isPosition } from '../places/gazetteer.ts'
import { LIFE_TAG, readLife } from '../tree/life-signs.ts'
import { isMissingField, type MissingField } from '../research/missing.ts'
import { PORTRAIT_TAG } from '../edit/photos.ts'
import { cleanPlace } from '../text/text.ts'
import { childOf, type GedcomDataset, type GedcomStructure } from './model.ts'
import { archivePath, isExternalFile } from './report.ts'

/**
 * Ce que l'application note et que la norme ne prévoit pas. À l'export, chaque information garde sa ligne propre à
 * l'application et reçoit un double que tout logiciel comprend : une note, une image, des coordonnées. À l'import, le
 * double est retiré s'il est resté identique. Les deux sens sont ici, pour qu'un fichier exporté redonne le même arbre.
 */

export const ROOT_TAG = '_ROOT'
export const IGNORED_TAG = '_IGNORED'
export const PLACE_TAG = '_PLACE'
export const APPROXIMATE_TAG = '_APPROXIMATE'

export interface ManualPlace {
  place: string
  latitude: number
  longitude: number
  /** null si le propriétaire ne l'a pas précisé. */
  isApproximate: boolean | null
}
/** Réglages d'un arbre qui ne sont dans aucune fiche. Les identifiants sont ceux du fichier. */
export interface AppState {
  root?: string
  ignored: ReadonlyMap<string, readonly MissingField[]>
  places: readonly ManualPlace[]
}

const ACT_LINES = [[REGISTER_TAG, 'Registre'], [VIEW_TAG, 'Vue'], [LINK_TAG, 'Adresse']] as const

/** Registre, vue et adresse d'un acte, en toutes lettres. */
function actNote(source: GedcomStructure): string | undefined {
  const lines = ACT_LINES.flatMap(([tag, label]) => {
    const text = childOf(source, tag)?.payload
    return text ? [`${label} : ${text}`] : []
  })
  return lines.length > 0 ? lines.join('\n') : undefined
}
function lifeNote(associate: GedcomStructure): string | undefined {
  const life = readLife(associate)
  return life && (life === 'alive' ? 'En vie à cette date, d’après l’acte' : 'Décédé à cette date, d’après l’acte')
}
/** Note qui double les lignes propres à l'application de cette structure. */
const noteFor = (one: GedcomStructure) => (one.tag === 'SOUR' && one.xref !== undefined ? actNote(one) : one.tag === 'ASSO' ? lifeNote(one) : undefined)

const degrees = (value: number, [positive, negative]: readonly [string, string]) => {
  const size = String(Math.abs(value))
  return `${value < 0 ? negative : positive}${size.includes('e') ? '0' : size}`
}
const coordinates = ({ latitude, longitude }: ManualPlace) => [structure('LATI', degrees(latitude, ['N', 'S'])), structure('LONG', degrees(longitude, ['E', 'W']))]
/** Un lieu approximatif n'est pas écrit dans les fiches : un autre logiciel le prendrait pour un point exact. */
const isExact = ({ isApproximate }: ManualPlace) => isApproximate === false
const byPlace = (places: readonly ManualPlace[]) => new Map(places.filter(isExact).map((one) => [one.place, one]))

/** La même structure, avec les doubles. */
export function addDoubles(record: GedcomStructure, places: readonly ManualPlace[]): GedcomStructure {
  const known = byPlace(places)
  const visit = (one: GedcomStructure): GedcomStructure => {
    const children = one.children.map(visit)
    const note = noteFor(one)
    if (note !== undefined) children.push(structure('NOTE', note))
    const own = one.tag === 'PLAC' && one.payload && !childOf(one, 'MAP') ? known.get(cleanPlace(one.payload)) : undefined
    if (own) children.push(structure('MAP', undefined, coordinates(own)))
    return children.length === one.children.length && children.every((child, rank) => child === one.children[rank]) ? one : { ...one, children }
  }
  return visit(record)
}

/** Lignes d'en-tête et de fiches qui portent les réglages de l'arbre. */
export function stateLines({ root, ignored, places }: AppState): { head: GedcomStructure[]; ofPerson: (xref: string) => GedcomStructure[] } {
  return {
    head: [
      ...(root === undefined ? [] : [{ ...structure(ROOT_TAG), pointer: root }]),
      ...places.map((one) => structure(PLACE_TAG, one.place, [
        ...coordinates(one), ...(one.isApproximate === null ? [] : [structure(APPROXIMATE_TAG, one.isApproximate ? 'Y' : 'N')]),
      ])),
    ],
    ofPerson: (xref) => (ignored.get(xref) ?? []).map((field) => structure(IGNORED_TAG, field)),
  }
}

/** Portrait trouvé dans le fichier : son image est à ranger avec les photos, et son nom à écrire dans `line`. */
export interface FoundPortrait {
  person: GedcomStructure
  line: GedcomStructure
  /** Nom dans l'archive. */
  entry: string
}
export interface AppLines extends AppState {
  portraits: FoundPortrait[]
}

const countLines = ({ lineCount, children }: GedcomStructure): number => children.reduce((sum, child) => sum + countLines(child), lineCount)

function readPlace(line: GedcomStructure): ManualPlace | undefined {
  const read = (tag: string, signs: string) => {
    const [, sign, text] = new RegExp(`^([${signs}])(\\d+(?:\\.\\d+)?)$`).exec(childOf(line, tag)?.payload ?? '') ?? []
    return sign === undefined ? NaN : Number(text) * (sign === signs[0] ? 1 : -1)
  }
  const [latitude, longitude] = [read('LATI', 'NS'), read('LONG', 'EW')]
  const choice = childOf(line, APPROXIMATE_TAG)?.payload
  return line.payload && isPosition([latitude, longitude]) ? { place: line.payload, latitude, longitude, isApproximate: choice === 'Y' ? true : choice === 'N' ? false : null } : undefined
}

/**
 * Reprend ces réglages dans un fichier exporté par l'application, et retire les doubles. Modifie les fiches lues. Un
 * fichier d'un autre logiciel ressort tel quel. `archiveFiles` : fichiers joints, sans lesquels un portrait n'est pas repris.
 */
export function takeAppLines(dataset: GedcomDataset, archiveFiles: readonly string[] = []): AppLines {
  const [head] = dataset.records
  const ignored = new Map<string, MissingField[]>()
  const places: ManualPlace[] = []
  let root: string | undefined
  const remove = (parent: GedcomStructure, isOut: (child: GedcomStructure) => boolean) => {
    parent.children = parent.children.filter((child) => {
      if (!isOut(child)) return true
      dataset.absorbedLines += countLines(child)
      return false
    })
  }

  if (head) {
    remove(head, (line) => {
      if (line.tag === ROOT_TAG && line.pointer !== undefined) {
        root ??= line.pointer
        return true
      }
      const place = line.tag === PLACE_TAG ? readPlace(line) : undefined
      if (place) places.push(place)
      return place !== undefined
    })
  }
  const known = byPlace(places)
  const visit = (one: GedcomStructure) => {
    const note = noteFor(one)
    const at = note === undefined ? -1 : one.children.findLastIndex(({ tag, payload, children }) => tag === 'NOTE' && payload === note && children.length === 0)
    const own = one.tag === 'PLAC' && one.payload ? known.get(cleanPlace(one.payload)) : undefined
    const [lati, long] = own ? coordinates(own) : []
    const isDouble = (map: GedcomStructure) => map.tag === 'MAP' && own !== undefined && map.children.length === 2 && childOf(map, 'LATI')?.payload === lati!.payload && childOf(map, 'LONG')?.payload === long!.payload
    if (at >= 0 || own) remove(one, (child) => child === one.children[at] || isDouble(child))
    one.children.forEach(visit)
  }
  dataset.records.forEach(visit)

  const files = new Set(archiveFiles.map((name) => name.normalize('NFC')))
  const images = new Map(dataset.records.filter(({ tag, xref }) => tag === 'OBJE' && xref !== undefined).map((record) => [record.xref!, record]))
  const portraits: FoundPortrait[] = []
  const dropped = new Set<GedcomStructure>()
  for (const person of dataset.records) {
    if (person.tag !== 'INDI') continue
    if (person.xref !== undefined) {
      const { xref } = person
      remove(person, ({ tag, payload }) => {
        if (tag !== IGNORED_TAG || !isMissingField(payload)) return false
        ignored.set(xref, [...(ignored.get(xref) ?? []), payload])
        return true
      })
    }
    const line = childOf(person, PORTRAIT_TAG)
    const image = line?.pointer === undefined ? undefined : images.get(line.pointer)
    const path = image && childOf(image, 'FILE')?.payload
    if (!line || !image || !path || isExternalFile(path) || !files.has(archivePath(path))) continue
    const double = person.children.find(({ tag, pointer }) => tag === 'OBJE' && pointer === image.xref)
    remove(person, (child) => child === double)
    delete line.pointer
    line.payload = path
    dropped.add(image)
    portraits.push({ person, line, entry: archivePath(path) })
  }
  if (dropped.size > 0) {
    dataset.records = dataset.records.filter((record) => {
      if (dropped.has(record)) dataset.absorbedLines += countLines(record)
      return !dropped.has(record)
    })
  }
  return { ...(root !== undefined && { root }), ignored, places, portraits }
}

/** Lignes que seule l'application écrit : son rapport d'import ne les donne pas pour inconnues. */
export const APP_TAGS: ReadonlySet<string> = new Set([REGISTER_TAG, VIEW_TAG, LINK_TAG, LIFE_TAG, PORTRAIT_TAG, ROOT_TAG, IGNORED_TAG, PLACE_TAG, APPROXIMATE_TAG])
