import type { ShareBranch } from '../tree/branch.ts'
import type { ExportFormat } from '../gedcom/export.ts'

/** Partage d'un arbre avec un invité. */

/** Droits proposés, du plus fermé au plus ouvert. */
export const SHARE_ROLES = ['reader', 'contributor', 'editor'] as const
export type ShareRole = (typeof SHARE_ROLES)[number]
export const isShareRole = (value: unknown): value is ShareRole => SHARE_ROLES.includes(value as ShareRole)

export interface TreeAccess {
  role: 'owner' | ShareRole
  /** Faux : les personnes vivantes arrivent masquées. */
  seesLiving: boolean
  /** Télécharger l'arbre dans un fichier : exactement ce que cette personne voit. */
  canDownload: boolean
  /** Seule branche ouverte, toujours en lecture. Absente : tout l'arbre. */
  branch?: ShareBranch
}
/** Choisir la racine et ignorer une information introuvable. */
export const canEdit = ({ role }: TreeAccess): boolean => role === 'owner' || role === 'editor'
/**
 * Modifier les fiches et lire leur historique. Il faut voir les personnes vivantes : sinon on corrigerait une fiche dont une
 * partie est cachée, et une fausse date pourrait révéler un proche masqué.
 */
export const canModify = (access: TreeAccess): boolean => canEdit(access) && access.seesLiving
/**
 * Proposer des changements, sans en écrire un seul : ils attendent qu'une personne qui peut modifier les valide. Comme pour
 * une modification, il faut voir les personnes vivantes : l'avant et l'après d'une proposition montre des fiches entières.
 */
export const canPropose = ({ role, seesLiving }: TreeAccess): boolean => role === 'contributor' && seesLiving
/** Lire la file des propositions : toutes pour qui les tranche, seulement les siennes pour un contributeur. */
export const seesProposals = (access: TreeAccess): boolean => canModify(access) || canPropose(access)
/** Lire la liste des actes et leur contenu entier. Un acte nomme tout le monde : il n'est ni pour qui les personnes vivantes sont masquées, ni pour qui n'a qu'une branche. */
export const seesActs = ({ seesLiving, branch }: TreeAccess): boolean => seesLiving && branch === undefined
/** Importer, renommer, supprimer et partager. */
export const isOwner = ({ role }: TreeAccess): boolean => role === 'owner'

export const INVITATION_DAYS = 30

export interface ShareInput {
  role: ShareRole
  seesLiving: boolean
  canDownload: boolean
  /** null : tout l'arbre. Une branche se partage en lecture seulement. */
  branch: ShareBranch | null
}
export interface Share extends ShareInput {
  userId: string
  email: string
  /** « pending » : l'invité ne s'est encore jamais connecté. */
  state: 'pending' | 'active' | 'expired'
  expiresAt: number
}

/** Ce qu'un invité peut emporter : l'arbre dans un fichier, ou un document à imprimer. */
export type DownloadFormat = ExportFormat | 'pdf'

/** Un fichier emporté par un invité. */
export interface Download {
  id: number
  /** null pour un ancien invité, dont l'adresse n'est plus gardée. */
  email: string | null
  format: DownloadFormat
  /** Une partie de l'arbre seulement. */
  isBranch: boolean
  seesLiving: boolean
  at: number
}

const EMAIL_MAX = 254
/** Adresse en minuscules, comme la donne Google. undefined si ce n'en est pas une. */
export function readEmail(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const email = value.trim().toLowerCase()
  return email.length <= EMAIL_MAX && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email) ? email : undefined
}
