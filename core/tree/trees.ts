import type { ChangeLine } from '../edit/changes.ts'
import type { ExportFormat, PreparedExport } from '../gedcom/export.ts'
import type { Loss } from '../gedcom/to551.ts'
import type { GedcomReport } from '../gedcom/report.ts'
import type { TreeAccess } from '../sharing/sharing.ts'

/** Couleurs proposées pour distinguer les arbres. */
export const TREE_COLORS = ['teal', 'blue', 'violet', 'pink', 'red', 'orange', 'green', 'stone'] as const
export type TreeColor = (typeof TREE_COLORS)[number]

/** Dans l'ordre d'affichage : l'accueil montre d'abord les arbres en cours. */
export const TREE_STATUSES = ['active', 'paused', 'archived'] as const
export type TreeStatus = (typeof TREE_STATUSES)[number]

export const TREE_NAME_MAX = 80

export interface PersonSummary {
  id: number
  name: string
  /** Années de naissance et de décès, prêtes à afficher. */
  life: string
}

export interface GlobalSearchResults {
  results: (PersonSummary & { treeId: number; isClose: boolean })[]
  /** Nombre de personnes trouvées, y compris celles qui ne sont pas renvoyées. */
  total: number
}

export interface ImportSummary {
  /** Vide si l'arbre a été commencé dans l'application. Vide aussi pour un invité : ce nom peut citer quelqu'un. */
  fileName: string
  importedAt: number
  individuals: number
  families: number
  sources: number
  media: number
}

export interface TreeSummary {
  id: number
  name: string
  color: TreeColor
  status: TreeStatus
  /** Ce que l'utilisateur peut faire de cet arbre. */
  access: TreeAccess
  root: PersonSummary | null
  /** null tant qu'aucun fichier n'a été importé. */
  import: ImportSummary | null
  /** État d'avant le dernier réimport, si l'on peut y revenir. `edits` : changements faits depuis, qui seraient effacés. null pour un invité. */
  previous: { fileName: string; importedAt: number; edits: number } | null
  /** Change à chaque import et à chaque modification d'une fiche. */
  version: string
  /** Propositions en attente : toutes pour qui les valide, les siennes pour un contributeur, 0 pour un lecteur. */
  proposals: number
  /** null quand aucun import n'est en cours ni à regarder, et pour un invité. */
  job: ImportJob | null
}

/** Réponse à une modification. `changeId` est null si rien n'a changé. */
export interface EditAnswer {
  tree: TreeSummary
  changeId: number | null
  /** Personne ajoutée ou reliée, le cas échéant. */
  personId?: number
  /** Acte ajouté ou modifié, le cas échéant. */
  actId?: number
}

export interface TreeInput {
  name: string
  color: TreeColor
  status: TreeStatus
}

export interface ReimportCounts {
  /** Personnes retrouvées, qui gardent leur identifiant interne. */
  kept: number
  added: number
  removed: number
}

export interface ImportReport extends GedcomReport {
  format: 'GED' | 'GDZ'
  fileName: string
  fileSize: number
  importedAt: number
  reimport: ReimportCounts | null
}

export type ImportStep = 'receiving' | 'reading' | 'comparing' | 'media' | 'saving'

/** Une personne du nouveau fichier, qui n'a pas encore d'identifiant interne. */
export interface ImportCandidate {
  key: string
  name: string
  life: string
  /** Vrai si elle porte le même identifiant GEDCOM que la personne cherchée. */
  sameXref: boolean
}

export interface ImportQuestion {
  /** Une personne en place qui porte un réglage. */
  person: PersonSummary
  isRoot: boolean
  /** Vrai si une information y est ignorée. */
  isMarked: boolean
  /** Vrai si le journal de recherche la cite. */
  isSought: boolean
  /** Vrai si des photos ou un portrait y ont été ajoutés. */
  hasPhotos: boolean
  /** Vrai si sa fiche a été ajoutée ou modifiée dans l'application. */
  isEdited: boolean
  /** Vide si personne ne lui ressemble dans le nouveau fichier. */
  candidates: ImportCandidate[]
  /** Réponse déjà donnée. Absente tant que la question se pose. */
  answer?: string | null
}

/** Ce que l'utilisateur peut choisir : une information changée des deux côtés, une fiche que le fichier change, ajoute ou n'a plus. */
export const MERGE_KINDS = ['conflict', 'changed', 'added', 'removed'] as const
export type MergeKind = (typeof MERGE_KINDS)[number]

/** Un point de la comparaison entre l'arbre et le nouveau fichier. */
export interface MergeItem {
  /** Reste la même tant que l'arbre et le fichier ne changent pas. */
  key: string
  kind: MergeKind
  about: 'person' | 'union' | 'act'
  title: string
  life?: string
  /** Fiche en place, si l'arbre l'a. */
  recordId?: number
  /** Pour une personne ajoutée : « Enfant de… ». */
  relation?: string
  /** `before` est la version de l'arbre, `after` celle du fichier. */
  lines: ChangeLine[]
  /** « mine » : l'arbre reste comme il est. « file » : le fichier est suivi. */
  default: 'mine' | 'file'
  choice: 'mine' | 'file'
  /** Supprimée dans l'application, et modifiée dans le fichier. */
  isDeletedHere?: boolean
  /** Une union que le fichier n'a plus. */
  isGone?: boolean
  isEdited?: boolean
  hasPhotos?: boolean
  isRoot?: boolean
  isMarked?: boolean
  isSought?: boolean
}
/** Choix de l'utilisateur, par point, ou par sorte pour tous les points sans choix propre. Le reste suit le choix par défaut. */
export type ImportChoices = Record<string, 'mine' | 'file'>

export interface MergePage {
  items: MergeItem[]
  total: number
}

export interface ImportPreview {
  before: Pick<ImportSummary, 'individuals' | 'families' | 'sources' | 'media'>
  after: Pick<ImportSummary, 'individuals' | 'families' | 'sources' | 'media'>
  counts: ReimportCounts
  questions: ImportQuestion[]
  /** Vrai si c'est exactement le fichier déjà en place. */
  isSameFile: boolean
  /** Fiches ajoutées, modifiées ou supprimées dans l'application. */
  edited: number
  /** Points à regarder, par sorte. Leur détail se demande à part. */
  points: Record<MergeKind, number>
}

export type ImportJob = { fileName: string } & (
  | { state: 'queued' }
  | { state: 'running'; step: ImportStep; done?: number; total?: number }
  | { state: 'confirm'; preview: ImportPreview }
  | { state: 'failed'; message: string }
)

/** Fichier préparé pour être téléchargé. */
export interface ExportResult {
  fileName: string
  size: number
  counts: PreparedExport['counts']
  /** Images citées dont le fichier manque déjà dans l'arbre. */
  missing: number
  /** Images laissées de côté, parce que le format n'en contient pas. */
  leftOut: number
  /** Lignes illisibles du fichier importé, qui ne sont pas réécrites. */
  unreadable: number
  losses: Loss[]
}
export type ExportJob = { id: string; format: ExportFormat } & (
  | { state: 'running' }
  | { state: 'ready'; result: ExportResult }
  | { state: 'failed'; message: string }
)

/** Réponses aux questions : identifiant de la personne en place, clé choisie ou null pour « aucune ». */
export type ImportAnswers = Record<string, string | null>

export const isTreeColor = (value: unknown): value is TreeColor => TREE_COLORS.includes(value as TreeColor)
export const isTreeStatus = (value: unknown): value is TreeStatus => TREE_STATUSES.includes(value as TreeStatus)

/** Nom nettoyé, ou undefined s'il est vide ou trop long. */
export function readTreeName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.replace(/\s+/g, ' ').trim()
  return name !== '' && name.length <= TREE_NAME_MAX ? name : undefined
}
