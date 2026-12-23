import type { AccountInfo, AuthorizedAccount, Contact, SessionInfo } from '../../core/sharing/account.ts'
import type { ActEdit } from '../../core/edit/act-entry.ts'
import type { ActDetails, ActList } from '../../core/edit/acts.ts'
import type { TreeHistory } from '../../core/edit/changes.ts'
import type { BranchChoice } from '../../core/tree/branch.ts'
import type { Case, CaseInput } from '../../core/research/cases.ts'
import type { CompactTree } from '../../core/tree/compact.ts'
import type { RecordEdit } from '../../core/edit/edit.ts'
import type { Position } from '../../core/places/gazetteer.ts'
import type { ClaudeLink, ClaudeLinkInput, ClaudeTreeAccess, NewClaudeLink } from '../../core/proposals/claude-link.ts'
import type { Pair } from '../../core/merge/duplicates.ts'
import type { CopyInput, CopyPreview } from '../../core/merge/copy-people.ts'
import type { MergeEdit, MergePreview } from '../../core/merge/merge-people.ts'
import type { CheckException, Checks, Limits } from '../../core/research/checks.ts'
import type { ExportFormat } from '../../core/gedcom/export.ts'
import type { Journal, ReadingInput } from '../../core/research/journal.ts'
import type { MissingField } from '../../core/research/missing.ts'
import type { Media, PersonDetails } from '../../core/tree/person-details.ts'
import type { Crop, PhotoEdit } from '../../core/edit/photos.ts'
import type { PrintRequest } from '../../core/print/print.ts'
import type { DraftTree } from '../../core/tree/drafts.ts'
import type { Proposal, ProposalFile, ProposalList, SentProposal } from '../../core/proposals/proposals.ts'
import type { CitedPerson } from '../../core/research/recurring.ts'
import type { NewPerson, RelativeEdit } from '../../core/edit/relatives.ts'
import type { LinkChange, TreeLinks } from '../../core/merge/same-person.ts'
import type { Download, Share, ShareInput } from '../../core/sharing/sharing.ts'
import type { EditAnswer, ExportJob, GlobalSearchResults, ImportAnswers, ImportChoices, ImportReport, MergeKind, MergePage, TreeInput, TreeSummary } from '../../core/tree/trees.ts'

/** Refus du serveur ou panne. Le message est prêt à afficher. */
export class ApiError extends Error {
  /** Code HTTP, absent si le serveur n'a pas répondu. */
  readonly status: number | undefined
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Une erreur inattendue est survenue.'

const UNREACHABLE = 'Le serveur ne répond pas. Vérifie que l’application est lancée.'

function readError(text: string, status: number): ApiError {
  try {
    const { error } = JSON.parse(text) as { error?: unknown }
    if (typeof error === 'string') return new ApiError(error, status)
  } catch {
    // Réponse d'un intermédiaire, pas de l'application.
  }
  return new ApiError('Le serveur a renvoyé une erreur inattendue.', status)
}

const EMERGENCY = '/auth/emergency'

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      // Le navigateur écrit lui-même l'en-tête d'un formulaire.
      ...(body instanceof FormData ? { body } : body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch {
    throw new ApiError(UNREACHABLE)
  }
  // Session expirée ou fermée depuis un autre appareil : la page rechargée demande la connexion et n'a plus rien en mémoire.
  if (response.status === 401 && path !== EMERGENCY) location.reload()
  const text = await response.text()
  if (!response.ok) throw readError(text, response.status)
  return (text ? JSON.parse(text) : undefined) as T
}

const formOf = (photo: Blob, fields: Record<string, string>) => {
  const form = new FormData()
  form.set('photo', photo, 'photo.jpg')
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return form
}

export const api = {
  readSession: () => call<SessionInfo>('GET', '/session'),
  /** Adresse de la page de connexion de Google. */
  startGoogle: (callbackURL: string) =>
    call<{ url: string }>('POST', '/auth/sign-in/social', { provider: 'google', callbackURL, errorCallbackURL: '/connexion' }),
  useEmergencyLink: (token: string) => call<unknown>('POST', EMERGENCY, { token }),
  signOut: () => call<unknown>('POST', '/auth/sign-out', {}),
  readAccount: () => call<AccountInfo>('GET', '/account'),
  /** Page publique de confidentialité : lisible sans être connecté. */
  readContact: () => call<Contact>('GET', '/contact'),
  saveContact: (contact: Contact) => call<void>('PUT', '/account/contact', contact),
  authorizeAccount: (email: string) => call<AuthorizedAccount[]>('POST', '/account/authorized', { email }),
  withdrawAccount: (email: string) => call<AuthorizedAccount[]>('DELETE', `/account/authorized/${encodeURIComponent(email)}`),
  deleteAccount: () => call<void>('DELETE', '/account'),
  /** Un appareil, ou tous les autres que celui-ci. */
  disconnect: (deviceId?: string) => call<void>('DELETE', `/account/devices${deviceId === undefined ? '' : `/${encodeURIComponent(deviceId)}`}`),
  listTrees: () => call<TreeSummary[]>('GET', '/trees'),
  createTree: (input: Pick<TreeInput, 'name' | 'color'>) => call<TreeSummary>('POST', '/trees', input),
  updateTree: (id: number, change: Partial<TreeInput> & { rootId?: number }) =>
    call<TreeSummary>('PATCH', `/trees/${id}`, change),
  deleteTree: (id: number) => call<void>('DELETE', `/trees/${id}`),
  listShares: (treeId: number) => call<Share[]>('GET', `/trees/${treeId}/shares`),
  invite: (treeId: number, input: ShareInput & { email: string }) => call<Share[]>('POST', `/trees/${treeId}/shares`, input),
  changeShare: (treeId: number, userId: string, change: Partial<ShareInput>) =>
    call<Share[]>('PATCH', `/trees/${treeId}/shares/${encodeURIComponent(userId)}`, change),
  removeShare: (treeId: number, userId: string) => call<Share[]>('DELETE', `/trees/${treeId}/shares/${encodeURIComponent(userId)}`),
  listClaudeLinks: () => call<ClaudeLink[]>('GET', '/claude'),
  createClaudeLink: (input: ClaudeLinkInput) => call<NewClaudeLink>('POST', '/claude', input),
  /** Accepte la demande de claude.ai, telle qu'elle est dans l'adresse de la page. Rend l'adresse où retourner. */
  acceptClaudeAi: (query: string, input: ClaudeLinkInput) => call<{ url: string }>('POST', '/claude/authorization', { query, ...input }),
  changeClaudeLink: (id: string, trees: ClaudeTreeAccess[]) => call<ClaudeLink[]>('PATCH', `/claude/${encodeURIComponent(id)}`, { trees }),
  cutClaudeLink: (id: string) => call<ClaudeLink[]>('DELETE', `/claude/${encodeURIComponent(id)}`),
  readReport: (id: number) => call<ImportReport | null>('GET', `/trees/${id}/report`),
  /** null tant qu'aucun fichier n'a été importé. */
  readCompactTree: (id: number) => call<CompactTree | null>('GET', `/trees/${id}/compact`),
  readPerson: (treeId: number, id: number) => call<PersonDetails>('GET', `/trees/${treeId}/people/${id}`),
  /** Ignore une information pour ces personnes, ou la signale de nouveau. */
  markField: (treeId: number, personIds: readonly number[], field: MissingField, isMarked: boolean) =>
    call<void>('POST', `/trees/${treeId}/exemptions`, { personIds, field, isMarked }),
  readLinks: (treeId: number) => call<TreeLinks>('GET', `/trees/${treeId}/links`),
  linkPeople: (treeId: number, change: LinkChange) => call<TreeLinks>('POST', `/trees/${treeId}/links`, change),
  readDuplicates: (treeId: number) => call<{ distinct: Pair[] }>('GET', `/trees/${treeId}/duplicates`),
  markDistinct: (treeId: number, personIds: Pair, isDistinct: boolean) => call<{ distinct: Pair[] }>('POST', `/trees/${treeId}/duplicates`, { personIds, isDistinct }),
  readMerge: (treeId: number, keptId: number, otherId: number) => call<MergePreview>('GET', `/trees/${treeId}/merges/${keptId}/${otherId}`),
  mergePeople: (treeId: number, version: string, edit: MergeEdit) => call<EditAnswer>('POST', `/trees/${treeId}/merges`, { version, ...edit }),
  /** `treeId` : l'arbre d'où l'on copie. La réponse d'une copie parle de l'autre. */
  previewCopy: (treeId: number, input: CopyInput) => call<CopyPreview>('POST', `/trees/${treeId}/copies/preview`, input),
  copyPeople: (treeId: number, input: CopyInput) => call<EditAnswer>('POST', `/trees/${treeId}/copies`, input),
  /** Seuils et exceptions des contrôles de cohérence. Chaque écriture les rend tous. */
  readChecks: (treeId: number) => call<Checks>('GET', `/trees/${treeId}/checks`),
  markCheck: (treeId: number, { rule, personIds, print }: CheckException, isNormal: boolean) => call<Checks>('POST', `/trees/${treeId}/checks`, { rule, personIds, print, isNormal }),
  saveCheckLimits: (treeId: number, limits: Limits) => call<Checks>('PUT', `/trees/${treeId}/checks/limits`, limits),
  /** Journal de recherche, réservé au propriétaire. Chaque écriture le rend entier. */
  readJournal: (treeId: number) => call<Journal>('GET', `/trees/${treeId}/readings`),
  saveReading: (treeId: number, reading: ReadingInput, id?: number) => call<Journal>(id === undefined ? 'POST' : 'PUT', `/trees/${treeId}/readings${id === undefined ? '' : `/${id}`}`, reading),
  /** Dossiers d'énigme, réservés au propriétaire eux aussi. Chaque écriture les rend tous. */
  readCases: (treeId: number) => call<Case[]>('GET', `/trees/${treeId}/cases`),
  openCase: (treeId: number, input: CaseInput) => call<{ id: number; cases: Case[] }>('POST', `/trees/${treeId}/cases`, input),
  saveCase: (treeId: number, id: number, input: CaseInput & { revision: number }) => call<Case[]>('PUT', `/trees/${treeId}/cases/${id}`, input),
  deleteCase: (treeId: number, id: number) => call<Case[]>('DELETE', `/trees/${treeId}/cases/${id}`),
  readCitations: (treeId: number) => call<CitedPerson[]>('GET', `/trees/${treeId}/citations`),
  deleteReading: (treeId: number, id: number) => call<Journal>('DELETE', `/trees/${treeId}/readings/${id}`),
  /** Position d'un lieu, choisie sur la carte. null rend la position automatique. */
  placeOnMap: (treeId: number, place: string, position: Position | null, isApproximate?: boolean) => call<void>('PUT', `/trees/${treeId}/places`, { place, position, isApproximate }),
  editRecord: (treeId: number, recordId: number, revision: string, edit: RecordEdit) =>
    call<EditAnswer>('POST', `/trees/${treeId}/records/${recordId}/edits`, { revision, edit }),
  /** `version` : l'arbre que l'utilisateur a sous les yeux. */
  editRelatives: (treeId: number, version: string, edit: RelativeEdit) =>
    call<EditAnswer>('POST', `/trees/${treeId}/relatives`, { version, edit }),
  addPhoto: (treeId: number, personId: number, photo: Blob, caption: string) =>
    call<EditAnswer>('POST', `/trees/${treeId}/people/${personId}/photos`, formOf(photo, { caption })),
  /** `portrait` est l'image déjà découpée, `recordId` et `crop` disent d'où elle vient. */
  choosePortrait: (treeId: number, personId: number, revision: string, portrait: Blob, recordId: number, { left, top, size }: Crop) =>
    call<EditAnswer>('POST', `/trees/${treeId}/people/${personId}/portrait`, formOf(portrait, { revision, recordId: String(recordId), left: String(left), top: String(top), size: String(size) })),
  editPhotos: (treeId: number, personId: number, revision: string, edit: PhotoEdit) =>
    call<EditAnswer>('POST', `/trees/${treeId}/people/${personId}/photo-edits`, { revision, edit }),
  readActs: (treeId: number) => call<ActList>('GET', `/trees/${treeId}/acts`),
  readAct: (treeId: number, actId: number) => call<ActDetails>('GET', `/trees/${treeId}/acts/${actId}`),
  /** `version` : l'arbre que l'utilisateur a sous les yeux. */
  saveAct: (treeId: number, version: string, edit: ActEdit, images: readonly Blob[] = []) => {
    const form = new FormData()
    form.set('version', version)
    form.set('edit', JSON.stringify(edit))
    for (const image of images) form.append('photo', image, 'acte.jpg')
    return call<EditAnswer>('POST', `/trees/${treeId}/acts`, form)
  },
  startTree: (treeId: number, person: NewPerson) => call<EditAnswer>('POST', `/trees/${treeId}/start`, { person }),
  readHistory: (treeId: number, { person, before }: { person?: number | undefined; before?: number | undefined }) => {
    const query = new URLSearchParams({ ...(person !== undefined && { person: String(person) }), ...(before !== undefined && { before: String(before) }) })
    return call<TreeHistory>('GET', `/trees/${treeId}/changes?${query}`)
  },
  undoChange: (treeId: number, changeId: number) => call<EditAnswer>('POST', `/trees/${treeId}/changes/${changeId}/undo`),
  readProposals: (treeId: number, view: 'pending' | 'decided') => call<ProposalList>('GET', `/trees/${treeId}/proposals?view=${view}`),
  readDrafts: (treeId: number) => call<DraftTree>('GET', `/trees/${treeId}/drafts`),
  /** Toutes ou aucune. `correction` : la dernière de la liste, telle que l'utilisateur l'a corrigée. */
  acceptProposals: (treeId: number, list: readonly { id: number; revision: string }[], correction?: Proposal) =>
    call<EditAnswer>('POST', `/trees/${treeId}/proposals/accept`, { proposals: list.map(({ id, revision }) => ({ id, revision })), correction }),
  refuseProposals: (treeId: number, ids: readonly number[], reason: string) => call<TreeSummary>('POST', `/trees/${treeId}/proposals/refuse`, { ids, reason }),
  propose: (treeId: number, proposal: Proposal, replaces?: number) => call<SentProposal>('POST', `/trees/${treeId}/proposals`, { proposal, replaces }),
  withdrawProposals: (treeId: number, ids: readonly number[]) => call<TreeSummary>('POST', `/trees/${treeId}/proposals/withdraw`, { ids }),
  addProposalImage: (treeId: number, id: number, image: Blob) => {
    const form = new FormData()
    form.set('photo', image, 'acte.jpg')
    return call<TreeSummary>('POST', `/trees/${treeId}/proposals/${id}/files`, form)
  },
  reopenProposal: (treeId: number, id: number) => call<TreeSummary>('POST', `/trees/${treeId}/proposals/${id}/reopen`),
  searchAllTrees: (query: string) => call<GlobalSearchResults>('GET', `/search?q=${encodeURIComponent(query)}`),
  /** Refait la comparaison avec ces réponses, sans rien enregistrer. */
  answerImport: (id: number, answers: ImportAnswers) => call<TreeSummary>('POST', `/trees/${id}/import/answers`, { answers }),
  readImportChanges: (id: number, kind: MergeKind, from: number) => call<MergePage>('GET', `/trees/${id}/import/changes?kind=${kind}&from=${from}`),
  confirmImport: (id: number, answers: ImportAnswers, choices: ImportChoices) =>
    call<TreeSummary>('POST', `/trees/${id}/import/confirm`, { answers, choices }),
  restoreImport: (id: number) => call<TreeSummary>('POST', `/trees/${id}/import/restore`),
  cancelImport: (id: number) => call<TreeSummary>('DELETE', `/trees/${id}/import`),
  /** Fichiers emportés par les invités. */
  listDownloads: (id: number) => call<Download[]>('GET', `/trees/${id}/downloads`),
  startExport: (id: number, format: ExportFormat, branch: BranchChoice) => call<ExportJob>('POST', `/trees/${id}/export`, { format, branch }),
  /** null si rien n'est préparé. */
  readExport: (id: number) => call<ExportJob | null>('GET', `/trees/${id}/export`),
}

export interface PrintedFile {
  content: ArrayBuffer
  fileName: string
  /** Tailles du texte sur le papier, en points. */
  points: { body: number; small: number }
  /** Images qui n'ont pas pu entrer dans le document. */
  leftOut: number
}
/** Prépare un document à imprimer. `signal` abandonne la demande : un réglage plus récent la remplace. */
export async function printDocument(treeId: number, request: PrintRequest, signal: AbortSignal): Promise<PrintedFile> {
  const response = await fetch(`/api/trees/${treeId}/print`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request), signal }).catch((error: unknown) => {
    if (signal.aborted) throw error
    throw new ApiError(UNREACHABLE)
  })
  if (response.status === 401) location.reload()
  if (!response.ok) throw readError(await response.text(), response.status)
  const [, name = ''] = /filename\*=UTF-8''(.+)$/.exec(response.headers.get('content-disposition') ?? '') ?? []
  const [body = 0, small = 0] = (response.headers.get('x-text-points') ?? '').split(' ').map(Number)
  return { content: await response.arrayBuffer(), fileName: decodeURIComponent(name) || 'Document.pdf', points: { body, small }, leftOut: Number(response.headers.get('x-images-left-out')) || 0 }
}

export const exportUrl = (treeId: number, id: string) => `/api/trees/${treeId}/export/${id}`
export const proofUrl = (treeId: number, { proposalId, rank }: ProposalFile) => `/api/trees/${treeId}/proposals/${proposalId}/files/${rank}`
export const mediaUrl = (treeId: number, { recordId, position }: Media) => `/api/trees/${treeId}/media/${recordId}/${position}`

/** Envoie un fichier. XMLHttpRequest est le seul à donner l'avancement d'un envoi. */
export function uploadTree(id: number, file: File, onProgress: (ratio: number) => void): Promise<TreeSummary> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `/api/trees/${id}/import?name=${encodeURIComponent(file.name)}`)
    request.setRequestHeader('content-type', 'application/octet-stream')
    request.upload.onprogress = ({ loaded, total }) => onProgress(total > 0 ? loaded / total : 0)
    request.onerror = () => reject(new ApiError('L’envoi du fichier a été interrompu.'))
    request.onload = () => {
      if (request.status === 401) location.reload()
      if (request.status >= 400) reject(readError(request.responseText, request.status))
      else resolve(JSON.parse(request.responseText) as TreeSummary)
    }
    request.send(file)
  })
}
