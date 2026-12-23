import type { AncestorFilter, Branch, Side } from '../tree/ancestors.ts'
import type { TreeIndex } from '../tree/compact.ts'
import { FIELD_STATES, isMissingField, type FieldState, type MissingField } from '../research/missing.ts'
import { PLACE_EVENTS, type MissingFilter, type MissingSort, type PlaceEvent } from '../research/missing-list.ts'
import { displayName, HIDDEN_NAME, ofPerson } from '../text/names.ts'
import { SCOPES, THEMES as STAT_THEMES, type Scope, type Theme as StatTheme } from '../statistics/stat-source.ts'
import type { JobAxis, Sex, StatisticsFilter } from '../statistics/statistics.ts'

/** Documents à imprimer : ce que l'utilisateur demande, et ce que le moteur de mise en page reçoit. Le contenu est préparé par les autres fichiers core/print-*.ts. */

/** Papiers de la maison, puis affiches. */
export const HOME_PAPERS = ['a4', 'a3'] as const
export const PAPERS = [...HOME_PAPERS, 'a2', 'a1', 'a0'] as const
export type Paper = (typeof PAPERS)[number]
/** Côtés d'une feuille, le petit d'abord, en millimètres. */
export const PAPER_SIZES: Record<Paper, readonly [number, number]> = { a4: [210, 297], a3: [297, 420], a2: [420, 594], a1: [594, 841], a0: [841, 1189] }

/** Sobre, décoratif, noir et blanc économe en encre. */
export const THEMES = ['sober', 'decorative', 'ink'] as const
export type Theme = (typeof THEMES)[number]

/** Taille du texte courant et du plus petit texte, en points. */
export const TEXT_SIZES = { normal: { body: 10, small: 8.5 }, large: { body: 12, small: 10 } } as const
export type TextSize = keyof typeof TEXT_SIZES
/** Plancher du cahier des charges : rien n'est écrit plus petit sur le papier. */
export const MIN_POINTS = 8

/** Contenu au choix. Les noms y sont toujours. « siblings » : frères et sœurs, dans l'arbre d'ascendance. « colors » : couleurs des quatre branches, dans les arbres dessinés. « acts » : image et texte de chaque acte, dans un livre. */
export const PRINT_CONTENTS = ['dates', 'places', 'jobs', 'photos', 'sosa', 'notes', 'sources', 'siblings', 'colors', 'acts'] as const
export type PrintContent = (typeof PRINT_CONTENTS)[number]

export type PrintSubject =
  | { kind: 'person'; personId: number }
  | { kind: 'family'; familyId: number }
  | ({ kind: 'ancestors'; personId: number } & AncestorFilter)
  | DrawnSubject
  | LinkSubject
  | StatisticsSubject
  | MissingSubject
  | BookSubject

/** Livre d'une branche, à partir d'une personne. */
export interface BookSubject {
  kind: 'book'
  personId: number
  way: 'ancestors' | 'descendants'
  /** Pour les ancêtres seulement. */
  side?: Side
  /** Dernière génération, la personne de départ étant la première. */
  to?: number
  /** Personnes vivantes remplacées par « Personne vivante », même pour qui les voit dans l'appli. */
  hidesLiving?: true
  /** Titre et mot d'introduction écrits par l'utilisateur. */
  title?: string
  preface?: string
}
export const MAX_BOOK_TITLE = 120
export const MAX_PREFACE = 5000

/** Schéma du lien entre deux personnes. `link` : rang du lien dessiné, du plus proche au plus lointain, ou tous. */
export interface LinkSubject { kind: 'link'; personId: number; otherId: number; link?: number | 'all' }

/** Personnes de l'arbre entier, réduites par le filtre « Ancêtres directs » quand `kept` est donné. */
interface TreeSubject { kept?: AncestorFilter }
export interface StatisticsSubject extends TreeSubject {
  kind: 'statistics'
  themes: readonly StatTheme[]
  filter: StatisticsFilter
  axis: JobAxis
  /** Compter les dates imprécises dans les âges. */
  isVague?: true
  /** Seconde sélection : le document compare alors les chiffres clés. */
  comparison?: StatisticsFilter & { scope: Scope }
}
export interface MissingSubject extends TreeSubject {
  kind: 'missing'
  filter: MissingFilter
  sort: MissingSort
  fields: readonly MissingField[]
  /** Seulement les personnes à qui il manque quelque chose dans ces colonnes. */
  isSought?: true
}
/** Document qui porte sur l'arbre entier, sans personne de départ. */
export const isWholeTree = (subject: PrintSubject): subject is StatisticsSubject | MissingSubject => subject.kind === 'statistics' || subject.kind === 'missing'

/** Arbre dessiné. `to` : dernière génération, la personne de départ étant la première. */
export type DrawnSubject =
  | { kind: 'ascent' | 'wheel'; personId: number; side?: Side; to?: number }
  /** `isDirect` : seulement les ancêtres directs de l'individu racine, et ceux qui y mènent. */
  | { kind: 'descent'; personId: number; to?: number; isDirect?: true }
export const isDrawnKind = (kind: PrintSubject['kind']) => ['ascent', 'wheel', 'descent', 'link'].includes(kind)
/** Contenu qui a un sens dans chaque document. */
export function contentsOf(kind: PrintSubject['kind']): readonly PrintContent[] {
  const without = (...left: PrintContent[]) => PRINT_CONTENTS.filter((one) => one !== 'acts' && !left.includes(one))
  switch (kind) {
    case 'book': return PRINT_CONTENTS
    case 'ancestors': return without('sosa', 'notes', 'sources', 'siblings', 'colors')
    case 'ascent': return without('notes', 'sources')
    case 'descent': return without('notes', 'sources', 'siblings')
    case 'link': return without('notes', 'sources', 'siblings', 'colors')
    case 'statistics': return []
    case 'missing': return ['sosa']
    case 'wheel': return ['dates', 'photos', 'sosa', 'colors']
    default: return without('siblings', 'colors')
  }
}

export interface PrintRequest {
  subject: PrintSubject
  theme: Theme
  paper: Paper
  textSize: TextSize
  contents: readonly PrintContent[]
}

/** Document impossible à préparer. Le message s'adresse à l'utilisateur. */
export class PrintError extends Error {
  override name = 'PrintError'
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0
const isGeneration = (value: unknown): value is number | undefined => value === undefined || (Number.isSafeInteger(value) && Number(value) > 0)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** Un filtre tapé à l'écran : assez long pour un nom de lieu entier. */
const isShortText = (value: unknown): value is string => typeof value === 'string' && value.length <= 200

/** null si le filtre n'a pas la bonne forme. */
function readAncestorFilter(value: unknown): AncestorFilter | null {
  if (!isObject(value)) return null
  const { side, from, to } = value
  if ((side !== undefined && side !== 'paternal' && side !== 'maternal') || !isGeneration(from) || !isGeneration(to)) return null
  return { ...(side && { side }), ...(from !== undefined && { from }), ...(to !== undefined && { to }) }
}
function readStatisticsFilter(value: unknown): StatisticsFilter | undefined {
  if (!isObject(value)) return undefined
  const { sex, century, place } = value
  if (!isShortText(place) || ![undefined, 'M', 'F', 'U'].includes(sex as Sex) || (century !== undefined && century !== 'none' && !Number.isSafeInteger(century))) return undefined
  return { place, ...(sex !== undefined && { sex: sex as Sex }), ...(century !== undefined && { century: century as number | 'none' }) }
}
function readStatistics(value: Record<string, unknown>): StatisticsSubject | undefined {
  const { themes, axis, isVague, comparison } = value
  const filter = readStatisticsFilter(value.filter)
  if (!filter || !Array.isArray(themes) || themes.length === 0 || !themes.every((one) => STAT_THEMES.includes(one as StatTheme)) || (axis !== 'century' && axis !== 'commune')) return undefined
  const other = comparison === undefined ? undefined : readStatisticsFilter(comparison)
  const scope = isObject(comparison) ? comparison.scope as Scope : undefined
  if (comparison !== undefined && (!other || !SCOPES.includes(scope!))) return undefined
  return {
    kind: 'statistics', themes: STAT_THEMES.filter((one) => themes.includes(one)), filter, axis,
    ...(isVague === true && { isVague }), ...(other && { comparison: { ...other, scope: scope! } }),
  }
}
function readMissing({ filter, sort, fields, isSought }: Record<string, unknown>): MissingSubject | undefined {
  if (!isObject(filter) || !isObject(sort) || !isObject(filter.states) || !Array.isArray(fields) || fields.length === 0 || !fields.every(isMissingField)) return undefined
  const { name, place, event, states } = filter
  if (!isShortText(name) || !isShortText(place) || !PLACE_EVENTS.includes(event as PlaceEvent)) return undefined
  const isStates = ([field, list]: [string, unknown]) => isMissingField(field) && Array.isArray(list) && list.every((one) => FIELD_STATES.includes(one as FieldState))
  if (!Object.entries(states as object).every(isStates) || (sort.by !== 'name' && !isMissingField(sort.by))) return undefined
  return {
    kind: 'missing', fields: [...new Set(fields)], filter: { name, place, event: event as PlaceEvent, states: states as MissingFilter['states'] },
    sort: { by: sort.by, ...(sort.isReversed === true && { isReversed: true }) }, ...(isSought === true && { isSought }),
  }
}

function readBook(personId: number, { way, side, to, hidesLiving, title, preface }: Record<string, unknown>): BookSubject | undefined {
  const isText = (one: unknown, longest: number): one is string | undefined => one === undefined || (typeof one === 'string' && one.length <= longest)
  if ((way !== 'ancestors' && way !== 'descendants') || !isGeneration(to) || !isText(title, MAX_BOOK_TITLE) || !isText(preface, MAX_PREFACE)) return undefined
  if (side !== undefined && ((side !== 'paternal' && side !== 'maternal') || way === 'descendants')) return undefined
  return {
    kind: 'book', personId, way, ...(side && { side }), ...(to !== undefined && { to }), ...(hidesLiving === true && { hidesLiving }),
    ...(title?.trim() && { title: title.trim() }), ...(preface?.trim() && { preface: preface.trim() }),
  }
}

function readSubject(value: unknown): PrintSubject | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { kind, personId, familyId, side, from, to, isDirect } = value as Record<string, unknown>
  if (kind === 'family') return isId(familyId) ? { kind, familyId } : undefined
  if (kind === 'statistics' || kind === 'missing') {
    const { kept } = value as { kept?: unknown }
    const own = kept === undefined ? undefined : readAncestorFilter(kept)
    const subject = kind === 'statistics' ? readStatistics(value as Record<string, unknown>) : readMissing(value as Record<string, unknown>)
    return subject && own !== null ? { ...subject, ...(own && { kept: own }) } : undefined
  }
  if (!isId(personId)) return undefined
  if (kind === 'link') {
    const { otherId, link } = value as Record<string, unknown>
    return isId(otherId) && (link === undefined || link === 'all' || isId(link)) ? { kind, personId, otherId, ...(link !== undefined && { link }) } : undefined
  }
  if (kind === 'person') return { kind, personId }
  if (kind === 'book') return readBook(personId, value as Record<string, unknown>)
  if (!isGeneration(from) || !isGeneration(to) || (side !== undefined && side !== 'paternal' && side !== 'maternal')) return undefined
  if (kind === 'ascent' || kind === 'wheel') return { kind, personId, ...(side && { side }), ...(to !== undefined && { to }) }
  if (kind === 'descent') return { kind, personId, ...(to !== undefined && { to }), ...(isDirect === true && { isDirect }) }
  if (kind !== 'ancestors') return undefined
  if (from !== undefined && to !== undefined && from > to) return undefined
  return { kind, personId, ...(side && { side }), ...(from !== undefined && { from }), ...(to !== undefined && { to }) }
}

/** undefined si la demande n'a pas la bonne forme. */
export function readPrintRequest(value: unknown): PrintRequest | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { subject: asked, paper, theme = 'sober', textSize, contents } = value as Record<string, unknown>
  const subject = readSubject(asked)
  if (!subject || !PAPERS.includes(paper as Paper) || (textSize !== 'normal' && textSize !== 'large')) return undefined
  if (!THEMES.includes(theme as Theme) || (!isDrawnKind(subject.kind) && !HOME_PAPERS.some((one) => one === paper))) return undefined
  // Un livre se relie : il n'existe qu'en A4.
  if (subject.kind === 'book' && paper !== 'a4') return undefined
  if (!Array.isArray(contents) || !contents.every((one) => PRINT_CONTENTS.includes(one as PrintContent))) return undefined
  return { subject, paper: paper as Paper, theme: theme as Theme, textSize, contents: PRINT_CONTENTS.filter((one) => contents.includes(one)) }
}

const familyOf = ({ unions }: TreeIndex, familyId: number) => {
  for (const list of unions.values()) for (const family of list) if (family.id === familyId) return family
  return undefined
}
export { familyOf as findUnion }

/** Titre du document, qui sert aussi de nom de fichier. undefined si son sujet n'est pas dans l'arbre. `name` : nom de l'arbre. */
export function printTitle(tree: TreeIndex, subject: PrintSubject, name = ''): string | undefined {
  if (isWholeTree(subject)) return name
  if (subject.kind === 'link') {
    const [one, other] = [tree.personOf.get(subject.personId), tree.personOf.get(subject.otherId)]
    return one && other && `${displayName(one)} et ${displayName(other)}`
  }
  if (subject.kind === 'family') {
    const names = familyOf(tree, subject.familyId)?.partners.map((id) => displayName(tree.personOf.get(id)))
    return names && names.join(' et ')
  }
  const person = tree.personOf.get(subject.personId)
  // Un livre s'appelle comme sa couverture. « Personne vivante » n'est pas un nom à y écrire.
  if (person && subject.kind === 'book') return subject.title ?? (person.isHidden ? 'Livre de famille' : `Les ${subject.way === 'ancestors' ? 'ancêtres' : 'descendants'} ${ofPerson(displayName(person))}`)
  return person && displayName(person)
}

const FILE_LABELS: Record<PrintSubject['kind'], string> = {
  person: 'Fiche', family: 'Fiche familiale', ancestors: 'Ascendance',
  ascent: 'Arbre d’ascendance', descent: 'Arbre de descendance', wheel: 'Roue d’ascendance',
  link: 'Lien de parenté', statistics: 'Statistiques', missing: 'Informations manquantes',
  // Son titre se suffit.
  book: '',
}
/** « Fiche Jean Témoin.pdf ». */
export function printFileName(kind: PrintSubject['kind'], title: string): string {
  // eslint-disable-next-line no-control-regex
  const name = title.replace(/[\u0000-\u001F<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
  return `${`${FILE_LABELS[kind]} ${name}`.trim().replace(/\.+$/, '')}.pdf`
}

/** Image à placer dans le document. Le serveur la cherche, avec les droits de la personne qui imprime. */
export type PrintImage = { key: string } & ({ kind: 'portrait'; personId: number } | { kind: 'media'; recordId: number; position: number })

/** Une personne citée, en une ligne. */
export interface PrintedPerson {
  name: string
  role?: string
  life?: string
  sosa?: string
}

export interface PrintedFact {
  label: string
  value?: string
  date?: string
  /** Lieu, époux, témoins, âge… une ligne chacun. */
  lines: string[]
  notes: string[]
  /** Numéros dans la liste des sources du document. */
  refs: number[]
}

export interface PrintedNote {
  text: string
  refs: number[]
}

export interface PrintedSource {
  number: number
  title: string
  detail: string
  link?: string
  /** Transcriptions et images de l'acte, dans un livre. */
  texts?: string[]
  pictures?: string[]
  /** Source plus haut dans la liste, qui porte déjà la même image ou le même texte. */
  sameAs?: number
  /** L'acte est aussi gardé en PDF, qui ne s'imprime pas dans un livre. */
  hasPdf?: true
}

export interface PrintedUnion {
  title: string
  children: PrintedPerson[]
}

/** Tout ce qu'une fiche dit d'une personne. */
export interface PrintedSheet extends PrintedPerson {
  portrait?: string
  otherNames: { label: string; text: string }[]
  parents: PrintedPerson[]
  facts: PrintedFact[]
  unions: PrintedUnion[]
  siblings: PrintedPerson[]
  /** Personnes liées, et actes d'autres personnes où elle est citée. */
  links: string[]
  notes: PrintedNote[]
  photos: { key: string; caption: string }[]
}

export interface PrintedChild extends PrintedPerson {
  /** Naissance, décès et conjoints. */
  facts: { label: string; text: string }[]
}

export interface PrintedAncestor {
  number: string
  name: string
  portrait?: string
  /** Déjà donné plus haut, sous ce numéro : le reste n'est pas répété. */
  sameAs?: string
  facts: { label: string; text: string }[]
}

export interface PrintedGeneration {
  title: string
  /** « 3 ancêtres connus sur 4 ». */
  count: string
  people: PrintedAncestor[]
}

/** Rôle d'un texte : sa couleur et sa graisse viennent du thème. */
export type TextRole = 'title' | 'strong' | 'body' | 'soft' | 'accent'

/** Élément posé sur une page, en millimètres depuis le coin haut gauche. */
export type PrintMark =
  /** `x` et `y` : début de la ligne de base. `angle` en degrés, dans le sens des aiguilles d'une montre. `page` : où mène un appui. */
  | { kind: 'text'; x: number; y: number; text: string; size: number; role: TextRole; angle?: number; page?: number }
  | { kind: 'card'; x: number; y: number; width: number; height: number; radius: number; branch?: Branch; isCenter?: boolean }
  /** Trait dont les angles sont arrondis. */
  | { kind: 'line'; points: [x: number, y: number][]; width: number; branch?: Branch; isDashed?: boolean }
  /** Contour fermé : un point de départ, puis des segments (2 nombres) et des courbes de Bézier (6 nombres). `strength` : part de couleur, de 0 à 1. */
  | { kind: 'shape'; start: [x: number, y: number]; steps: number[][]; width: number; strength: number; branch?: Branch }
  | { kind: 'image'; key: string; x: number; y: number; size: number }
  /** Pastille de la légende. */
  | { kind: 'swatch'; x: number; y: number; size: number; branch: Branch }

export interface PrintedDrawing {
  /** Taille d'une page, en millimètres. */
  width: number
  height: number
  /** Tailles obtenues sur le papier, en points : un petit arbre grandit pour remplir sa feuille. */
  points: { body: number; small: number }
  pages: PrintMark[][]
}

/** Ce qu'un livre raconte d'une personne. */
export interface PrintedTale extends PrintedPerson {
  /** Repère de la page où elle est racontée. */
  key: string
  number?: string
  portrait?: string
  /** Déjà racontée à cet autre repère : le reste n'est pas répété. */
  sameAs?: string
  otherNames: string[]
  parents: (PrintedPerson & { to?: string })[]
  /** Phrases, dans l'ordre de la vie. */
  story: PrintedNote[]
  /** Ses unions qui ne sont pas racontées ici. */
  unions: PrintedUnion[]
  links: string[]
  notes: PrintedRemark[]
}
export interface PrintedRemark extends PrintedNote {
  /** Événement dont parle la note. */
  label?: string
}
/** Enfant d'un couple : un renvoi vers sa page, ou son histoire sur place. */
export interface PrintedBookChild extends PrintedPerson {
  number?: string
  to?: string
  tale?: PrintedTale
}
export interface PrintedCouple {
  /** « Avec Rose Exemple », si la personne a plusieurs unions. */
  title?: string
  partner?: PrintedTale
  story: PrintedNote[]
  children: PrintedBookChild[]
  notes: PrintedRemark[]
}
export interface PrintedEntry {
  /** Une personne, ou les deux parents d'une personne du chapitre d'avant. */
  heads: PrintedTale[]
  couples: PrintedCouple[]
  /** Ce qui rend un lien peu sûr. */
  warnings: string[]
  photos: { key: string; caption: string }[]
}
export interface PrintedBook {
  /** Portraits de la couverture. */
  portraits: string[]
  preface: string[]
  figures: { value: string; label: string }[]
  /** « Métiers » : les plus fréquents, avec leur nombre. */
  highlights: { label: string; items: string[] }[]
  /** Comment lire les numéros. */
  numbering?: string
  drawing?: PrintedDrawing
  chapters: { title: string; detail: string; entries: PrintedEntry[] }[]
  /** Par nom de famille. `to` : repère de la page. */
  index: { surname: string; people: { name: string; life?: string; to: string }[] }[]
}

interface PrintedBase {
  title: string
  subtitle: string
  sources: PrintedSource[]
  images: PrintImage[]
  /** Des informations manquent, parce qu'elles concernent des personnes vivantes masquées. */
  remark?: string
}
export type PrintedDocument =
  | (PrintedBase & { kind: 'person'; sheet: PrintedSheet })
  | (PrintedBase & { kind: 'family'; partners: PrintedSheet[]; facts: PrintedFact[]; children: PrintedChild[]; notes: PrintedNote[]; photos: { key: string; caption: string }[] })
  | (PrintedBase & { kind: 'ancestors'; generations: PrintedGeneration[] })
  | (PrintedBase & { kind: 'drawing'; drawing: PrintedDrawing })
  | (PrintedBase & { kind: 'book'; book: PrintedBook })
  /** `details` : ce que le document compte, une ligne chacun. */
  | (PrintedBase & { kind: 'statistics'; details: string[]; themes: PrintedTheme[] })
  | (PrintedBase & { kind: 'missing'; details: string[]; columns: { label: string; count: number }[]; rows: PrintedGapRow[] })

/** Chiffre clé, toujours avec son effectif. */
export interface PrintedFigure {
  label: string
  value: string
  detail: string
  /** Trop peu de cas pour conclure. */
  isSmall?: boolean
}
/** Part d'un ensemble, dans l'ordre des niveaux. */
export type PrintedChart =
  /** Colonnes empilées. `name` : ce que dit la barre. */
  | { kind: 'columns'; levels: string[]; bars: { name: string; total: number; parts: number[] }[] }
  | { kind: 'ranks'; rows: { label: string; count: number }[]; more?: string }
  | { kind: 'grid'; columns: string[]; rows: { label: string; cells: ({ text: string; heat: number } | null)[] }[] }
  | { kind: 'stack'; levels: string[]; rows: { label: string; total: string; isSmall: boolean; parts: number[] }[] }
  | { kind: 'shares'; rows: { label: string; count: number; known: number }[] }
/** Tableau simple. La première colonne nomme la ligne. */
export interface PrintedTable {
  title: string
  head?: string[]
  rows: string[][]
}
export interface PrintedCard {
  title: string
  help: string
  /** Prend toute la largeur. */
  isWide: boolean
  figures: PrintedFigure[]
  warning?: string
  chart?: PrintedChart
  tables: PrintedTable[]
  /** « Non comptés : 3 sans date. » */
  excluded?: string
}
export interface PrintedTheme {
  title: string
  cards: PrintedCard[]
  comparison?: { label: string; values: (PrintedFigure | null)[] }[]
  /** Cadres sans rien à calculer. */
  empty?: string
}

/** Une case du tableau des informations manquantes. */
export interface PrintedGap {
  state: FieldState
  text?: string
  note?: string
  /** Où chercher : « entre 1812 et 1820 ». */
  period?: string
}
export interface PrintedGapRow extends PrintedPerson {
  cells: PrintedGap[]
}

/** Au-delà, un mot sans espace déborderait de sa colonne. */
const LONGEST_WORD = 24
/** Ajoute des coupures invisibles dans les mots démesurés, comme une adresse web : aucun texte ne sort de la page. */
export const breakable = (text: string, longest = LONGEST_WORD): string =>
  text.replace(new RegExp(`\\S{${longest + 1},}`, 'gu'), (word) => (word.match(new RegExp(`.{1,${longest}}`, 'gsu')) ?? [word]).join('\u200B'))

export const HIDDEN_REMARK = 'Certaines informations ne sont pas imprimées, parce qu’elles concernent aussi une personne vivante.'
export const HIDDEN_SUBJECT = `La fiche d’une personne masquée ne s’imprime pas : elle ne contient que « ${HIDDEN_NAME} ».`
