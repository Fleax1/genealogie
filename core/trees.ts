import type { ExportFormat, PreparedExport } from './gedcom/export.ts'
import type { Loss } from './gedcom/to551.ts'
import type { GedcomReport } from './gedcom/report.ts'
import type { TreeAccess } from './sharing.ts'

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
  /** Change à chaque import et à chaque modification d'une fiche. */
  version: string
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
  /** Vrai si des photos ou un portrait y ont été ajoutés. */
  hasPhotos: boolean
  /** Vide si personne ne lui ressemble dans le nouveau fichier. */
  candidates: ImportCandidate[]
}

export interface ImportPreview {
  before: Pick<ImportSummary, 'individuals' | 'families' | 'sources' | 'media'>
  after: Pick<ImportSummary, 'individuals' | 'families' | 'sources' | 'media'>
  counts: ReimportCounts
  questions: ImportQuestion[]
  /** Vrai si c'est exactement le fichier déjà en place. */
  isSameFile: boolean
  /** Fiches modifiées dans l'application, que le fichier remplacera. */
  edited: number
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
