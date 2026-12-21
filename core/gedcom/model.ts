/** Structure GEDCOM 7 : un tag, une valeur ou un pointeur, et des sous-structures. */
export interface GedcomStructure {
  tag: string
  xref?: string
  /** Valeur en texte, lignes de suite comprises. */
  payload?: string
  /** Identifiant visé, avec ses arobases. */
  pointer?: string
  children: GedcomStructure[]
  /** Première ligne dans le fichier. */
  line: number
  /** Nombre de lignes du fichier que porte cette structure. 0 si elle a été créée par la conversion. */
  lineCount: number
  /** Ligne d'origine, « TAG valeur », quand la conversion depuis le 5.5.1 l'a changée. */
  original?: string
}

export interface UnreadableLine {
  line: number
  text: string
}

export interface GedcomSource {
  id?: string
  version?: string
}

export interface GedcomDataset {
  /** Version déclarée dans l'en-tête. */
  version?: string
  encoding: string
  source: GedcomSource
  records: GedcomStructure[]
  /** Lignes hors grammaire, conservées telles quelles. */
  unreadable: UnreadableLine[]
  /** Avertissements sur le fichier entier, prêts à afficher. */
  warnings: string[]
  /** Lignes non vides du fichier. */
  lineTotal: number
  /** Lignes d'en-tête 5.5.1 lues puis sans équivalent en version 7 (encodage, forme). */
  absorbedLines: number
}

/** Fichier refusé. Le message s'adresse à l'utilisateur et ne cite aucune donnée du fichier. */
export class GedcomError extends Error {
  override name = 'GedcomError'
}

export const VOID_POINTER = '@VOID@'

export function childOf(parent: GedcomStructure, tag: string): GedcomStructure | undefined {
  return parent.children.find((child) => child.tag === tag)
}
