import type { CompactTree } from '../../core/compact.ts'
import type { MissingField } from '../../core/missing.ts'
import type { Media, PersonDetails } from '../../core/person-details.ts'
import type { GlobalSearchResults, ImportAnswers, ImportReport, TreeInput, TreeSummary } from '../../core/trees.ts'

/** Refus du serveur ou panne. Le message est prêt à afficher. */
export class ApiError extends Error {}

const UNREACHABLE = 'Le serveur ne répond pas. Vérifie que l’application est lancée.'

function readError(text: string): ApiError {
  try {
    const { error } = JSON.parse(text) as { error?: unknown }
    if (typeof error === 'string') return new ApiError(error)
  } catch {
    // Réponse d'un intermédiaire, pas de l'application.
  }
  return new ApiError('Le serveur a renvoyé une erreur inattendue.')
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch {
    throw new ApiError(UNREACHABLE)
  }
  const text = await response.text()
  if (!response.ok) throw readError(text)
  return (text ? JSON.parse(text) : undefined) as T
}

export const api = {
  listTrees: () => call<TreeSummary[]>('GET', '/trees'),
  createTree: (input: Pick<TreeInput, 'name' | 'color'>) => call<TreeSummary>('POST', '/trees', input),
  updateTree: (id: number, change: Partial<TreeInput> & { rootId?: number }) =>
    call<TreeSummary>('PATCH', `/trees/${id}`, change),
  deleteTree: (id: number) => call<void>('DELETE', `/trees/${id}`),
  readReport: (id: number) => call<ImportReport | null>('GET', `/trees/${id}/report`),
  /** null tant qu'aucun fichier n'a été importé. */
  readCompactTree: (id: number) => call<CompactTree | null>('GET', `/trees/${id}/compact`),
  readPerson: (treeId: number, id: number) => call<PersonDetails>('GET', `/trees/${treeId}/people/${id}`),
  markField: (treeId: number, personId: number, field: MissingField, isMarked: boolean) =>
    call<void>(isMarked ? 'PUT' : 'DELETE', `/trees/${treeId}/people/${personId}/exemptions/${field}`),
  searchAllTrees: (query: string) => call<GlobalSearchResults>('GET', `/search?q=${encodeURIComponent(query)}`),
  confirmImport: (id: number, answers: ImportAnswers) =>
    call<TreeSummary>('POST', `/trees/${id}/import/confirm`, { answers }),
  cancelImport: (id: number) => call<TreeSummary>('DELETE', `/trees/${id}/import`),
}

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
      if (request.status >= 400) reject(readError(request.responseText))
      else resolve(JSON.parse(request.responseText) as TreeSummary)
    }
    request.send(file)
  })
}
