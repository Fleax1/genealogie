import type { AncestorFilter, Branch, Side } from './ancestors.ts'
import type { TreeIndex } from './compact.ts'
import { displayName, HIDDEN_NAME } from './names.ts'

/** Documents à imprimer : ce que l'utilisateur demande, et ce que le moteur de mise en page reçoit. Le contenu est préparé par core/print-sheet.ts et core/print-ancestors.ts. */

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

/** Contenu au choix. Les noms y sont toujours. « siblings » : frères et sœurs, dans l'arbre d'ascendance. « colors » : couleurs des quatre branches, dans les arbres dessinés. */
export const PRINT_CONTENTS = ['dates', 'places', 'jobs', 'photos', 'sosa', 'notes', 'sources', 'siblings', 'colors'] as const
export type PrintContent = (typeof PRINT_CONTENTS)[number]

export type PrintSubject =
  | { kind: 'person'; personId: number }
  | { kind: 'family'; familyId: number }
  | ({ kind: 'ancestors'; personId: number } & AncestorFilter)
  | DrawnSubject

/** Arbre dessiné. `to` : dernière génération, la personne de départ étant la première. */
export type DrawnSubject =
  | { kind: 'ascent' | 'wheel'; personId: number; side?: Side; to?: number }
  /** `isDirect` : seulement les ancêtres directs de l'individu racine, et ceux qui y mènent. */
  | { kind: 'descent'; personId: number; to?: number; isDirect?: true }
export const isDrawn = (subject: PrintSubject): subject is DrawnSubject => ['ascent', 'wheel', 'descent'].includes(subject.kind)
/** Contenu qui a un sens dans chaque document. */
export function contentsOf(kind: PrintSubject['kind']): readonly PrintContent[] {
  const without = (...left: PrintContent[]) => PRINT_CONTENTS.filter((one) => !left.includes(one))
  switch (kind) {
    case 'ancestors': return without('sosa', 'notes', 'sources', 'siblings', 'colors')
    case 'ascent': return without('notes', 'sources')
    case 'descent': return without('notes', 'sources', 'siblings')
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

function readSubject(value: unknown): PrintSubject | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { kind, personId, familyId, side, from, to, isDirect } = value as Record<string, unknown>
  if (kind === 'family') return isId(familyId) ? { kind, familyId } : undefined
  if (!isId(personId)) return undefined
  if (kind === 'person') return { kind, personId }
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
  if (!THEMES.includes(theme as Theme) || (!isDrawn(subject) && !HOME_PAPERS.some((one) => one === paper))) return undefined
  if (!Array.isArray(contents) || !contents.every((one) => PRINT_CONTENTS.includes(one as PrintContent))) return undefined
  return { subject, paper: paper as Paper, theme: theme as Theme, textSize, contents: PRINT_CONTENTS.filter((one) => contents.includes(one)) }
}

const familyOf = ({ unions }: TreeIndex, familyId: number) => {
  for (const list of unions.values()) for (const family of list) if (family.id === familyId) return family
  return undefined
}
export { familyOf as findUnion }

/** Titre du document, qui sert aussi de nom de fichier. undefined si son sujet n'est pas dans l'arbre. */
export function printTitle(tree: TreeIndex, subject: PrintSubject): string | undefined {
  if (subject.kind === 'family') {
    const names = familyOf(tree, subject.familyId)?.partners.map((id) => displayName(tree.personOf.get(id)))
    return names && names.join(' et ')
  }
  const person = tree.personOf.get(subject.personId)
  return person && displayName(person)
}

const FILE_LABELS: Record<PrintSubject['kind'], string> = {
  person: 'Fiche', family: 'Fiche familiale', ancestors: 'Ascendance',
  ascent: 'Arbre d’ascendance', descent: 'Arbre de descendance', wheel: 'Roue d’ascendance',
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

/** Au-delà, un mot sans espace déborderait de sa colonne. */
const LONGEST_WORD = 24
/** Ajoute des coupures invisibles dans les mots démesurés, comme une adresse web : aucun texte ne sort de la page. */
export const breakable = (text: string): string =>
  text.replace(new RegExp(`\\S{${LONGEST_WORD + 1},}`, 'gu'), (word) => (word.match(new RegExp(`.{1,${LONGEST_WORD}}`, 'gsu')) ?? [word]).join('\u200B'))

export const HIDDEN_REMARK = 'Certaines informations ne sont pas imprimées, parce qu’elles concernent aussi une personne vivante.'
export const HIDDEN_SUBJECT = `La fiche d’une personne masquée ne s’imprime pas : elle ne contient que « ${HIDDEN_NAME} ».`
