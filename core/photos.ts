import { EditError, isFields, isRank, readLine, rebuild, structure } from './edit.ts'
import { childOf, type GedcomStructure } from './gedcom/model.ts'

/**
 * Photos ajoutées dans l'application et portrait d'une personne. Tout est dans la structure GEDCOM de la fiche, comme le
 * reste : l'historique, l'annulation et le masquage n'ont donc rien de particulier à prévoir.
 *
 * Une photo est un enregistrement OBJE, cité par la fiche avec sa légende. Le portrait est une ligne `_PORTRAIT`, qui
 * nomme une petite image carrée déjà découpée, et cite la photo d'où elle vient avec le cadrage (CROP dans la norme).
 */

export const PHOTO_FOLDER = 'photos'
export const PORTRAIT_TAG = '_PORTRAIT'
/** Des chiffres seulement : un mot du nom d'un fichier ne doit pas passer pour un prénom. */
const PHOTO_NAME = /^\d{24}\.jpg$/
const PREFIX = `${PHOTO_FOLDER}/`

/** Vrai pour un fichier rangé avec les photos. Ceux d'un import ont un nom plus court. */
export const isPhotoName = (name: string) => PHOTO_NAME.test(name)

/** Zone d'une image, en pixels. Le portrait est carré. */
export interface Crop {
  left: number
  top: number
  size: number
}
export type PhotoEdit =
  | { kind: 'caption'; recordId: number; caption: string }
  | { kind: 'remove'; recordId: number }
  | { kind: 'no-portrait' }

export const newPhotoRecord = (xref: string, name: string): GedcomStructure =>
  ({ ...structure('OBJE', undefined, [structure('FILE', PREFIX + name, [structure('FORM', 'image/jpeg')])]), xref })

const fileName = (path: string | undefined) => {
  const name = path?.startsWith(PREFIX) ? path.slice(PREFIX.length) : ''
  return isPhotoName(name) ? name : undefined
}
/** Fichiers d'un enregistrement OBJE créé par l'application. */
export const photoFiles = (record: GedcomStructure): { path: string; name: string }[] =>
  record.children.flatMap(({ tag, payload }) => {
    const name = tag === 'FILE' ? fileName(payload) : undefined
    return name === undefined ? [] : [{ path: payload!, name }]
  })

export interface PortraitLine {
  /** Fichier de la petite image. */
  name: string
  /** Photo d'origine. Absente si elle a disparu avec un réimport. */
  source?: string
  crop?: Crop
}
export function readPortrait(person: GedcomStructure): PortraitLine | undefined {
  const line = childOf(person, PORTRAIT_TAG)
  const name = fileName(line?.payload)
  if (!line || name === undefined) return undefined
  const link = childOf(line, 'OBJE')
  const area = link && childOf(link, 'CROP')
  const [left, top, size] = ['LEFT', 'TOP', 'WIDTH'].map((tag) => Number(area && childOf(area, tag)?.payload))
  const crop = isRank(left) && isRank(top) && isRank(size) && size > 0 ? { left, top, size } : undefined
  return { name, ...(link?.pointer && { source: link.pointer }), ...(crop && { crop }) }
}

const isLink = (xref: string) => (child: GedcomStructure) => child.tag === 'OBJE' && child.pointer === xref
const linkTo = (xref: string, caption: string): GedcomStructure =>
  ({ ...structure('OBJE', undefined, caption === '' ? [] : [structure('TITL', caption)]), pointer: xref })
const withoutPortrait = (person: GedcomStructure): GedcomStructure =>
  (childOf(person, PORTRAIT_TAG) ? { ...person, children: person.children.filter(({ tag }) => tag !== PORTRAIT_TAG) } : person)

export const addPhotoLink = (person: GedcomStructure, xref: string, caption: string) => rebuild(person, new Map(), [linkTo(xref, caption)])

export function setCaption(person: GedcomStructure, xref: string, caption: string): GedcomStructure {
  const at = person.children.findIndex(isLink(xref))
  if (at < 0) throw new EditError('Cette photo n’est plus sur cette fiche.')
  const link = person.children[at]!
  if ((childOf(link, 'TITL')?.payload ?? '') === caption) return person
  const others = link.children.filter(({ tag }) => tag !== 'TITL')
  return rebuild(person, new Map([[at, { ...link, children: [...others, ...linkTo(xref, caption).children] }]]))
}

/** Retire la photo de la fiche. Le portrait qui en vient part avec elle. */
export function removePhotoLink(person: GedcomStructure, xref: string): GedcomStructure {
  if (!person.children.some(isLink(xref))) throw new EditError('Cette photo n’est plus sur cette fiche.')
  const bare = readPortrait(person)?.source === xref ? withoutPortrait(person) : person
  return { ...bare, children: bare.children.filter((child) => !isLink(xref)(child)) }
}

/** `portrait` null pour revenir aux initiales. */
export function setPortrait(person: GedcomStructure, portrait: PortraitLine | null): GedcomStructure {
  const bare = withoutPortrait(person)
  if (!portrait) return bare
  const { name, source, crop } = portrait
  if (source !== undefined && !person.children.some(isLink(source))) throw new EditError('Cette photo n’est plus sur cette fiche.')
  const area = crop && structure('CROP', undefined, [
    structure('TOP', String(crop.top)), structure('LEFT', String(crop.left)), structure('HEIGHT', String(crop.size)), structure('WIDTH', String(crop.size)),
  ])
  const link = source === undefined ? [] : [{ ...structure('OBJE', undefined, area ? [area] : []), pointer: source }]
  return rebuild(bare, new Map(), [structure(PORTRAIT_TAG, PREFIX + name, link)])
}

/** La fiche sans ce que l'application y a ajouté en photos : le reste est comparé au fichier importé. */
export function withoutPhotos(person: GedcomStructure, isPhoto: (xref: string) => boolean): GedcomStructure {
  const bare = withoutPortrait(person)
  return { ...bare, children: bare.children.filter(({ tag, pointer }) => tag !== 'OBJE' || pointer === undefined || !isPhoto(pointer)) }
}

/** Photos et portrait d'une personne, à remettre sur sa fiche après un réimport. */
export interface Album {
  links: GedcomStructure[]
  portrait?: PortraitLine
}
export function readAlbum(person: GedcomStructure, isPhoto: (xref: string) => boolean): Album | undefined {
  const links = person.children.filter(({ tag, pointer }) => tag === 'OBJE' && pointer !== undefined && isPhoto(pointer))
  const portrait = readPortrait(person)
  return links.length > 0 || portrait ? { links, ...(portrait && { portrait }) } : undefined
}
/** `rename` donne l'identifiant d'une image dans le nouvel arbre. undefined si elle n'y est plus : le portrait reste, sans sa photo. */
export function restoreAlbum(person: GedcomStructure, { links, portrait }: Album, rename: (xref: string) => string | undefined): GedcomStructure {
  const next = rebuild(person, new Map(), links.map((link) => ({ ...link, pointer: rename(link.pointer!) ?? link.pointer! })))
  if (!portrait) return next
  const { source, crop, name } = portrait
  const found = source === undefined ? undefined : rename(source)
  const isLinked = found !== undefined && next.children.some(isLink(found))
  return setPortrait(next, { name, ...(isLinked && { source: found, ...(crop && { crop }) }) })
}

// Cadrage d'un portrait.

export const MAX_ZOOM = 8

/** Carré de départ : le plus grand possible, un peu au-dessus du milieu, où se trouve souvent un visage. */
export function firstCrop(width: number, height: number): Crop {
  const size = Math.min(width, height)
  return clampCrop({ left: (width - size) / 2, top: (height - size) * 0.3, size }, width, height)
}
/** Même zone, gardée dans l'image, en pixels entiers. */
export function clampCrop({ left, top, size }: Crop, width: number, height: number): Crop {
  const largest = Math.min(width, height)
  const side = Math.max(1, Math.round(Math.min(largest, Math.max(size, largest / MAX_ZOOM))))
  const within = (start: number, room: number) => Math.round(Math.min(Math.max(start, 0), room - side))
  return { left: within(left, width), top: within(top, height), size: side }
}
/** Agrandit ou réduit autour du centre. `zoom` vaut 1 pour le plus grand carré. */
export function zoomCrop({ left, top, size }: Crop, zoom: number, width: number, height: number): Crop {
  const next = Math.min(width, height) / zoom
  return clampCrop({ left: left + (size - next) / 2, top: top + (size - next) / 2, size: next }, width, height)
}

// Lecture d'une demande venue du navigateur.

export function readCrop(value: unknown): Crop | undefined {
  if (!isFields(value)) return undefined
  const { left, top, size } = value
  return isRank(left) && isRank(top) && isRank(size) && size > 0 ? { left, top, size } : undefined
}

/** undefined si la demande n'a pas la bonne forme. */
export function readPhotoEdit(value: unknown): PhotoEdit | undefined {
  if (!isFields(value)) return undefined
  const { kind, recordId } = value
  if (kind === 'no-portrait') return { kind }
  if (!isRank(recordId)) return undefined
  if (kind === 'remove') return { kind, recordId }
  const caption = kind === 'caption' ? readLine(value.caption) : undefined
  return caption === undefined ? undefined : { kind: 'caption', recordId, caption }
}
