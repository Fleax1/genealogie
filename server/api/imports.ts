import { Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { type ImportAnswers, type ImportChoices, MERGE_KINDS } from '../../core/tree/trees.ts'
import { readReport } from '../trees/queries.ts'
import { readId, readJson } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

const FILE_NAME_MAX = 200
/** Points de la comparaison envoyés en une fois. */
const MERGE_PAGE = 50

function readAnswers(value: unknown): ImportAnswers | undefined {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null) return undefined
  const entries = Object.entries(value)
  return entries.every(([, answer]) => answer === null || typeof answer === 'string') ? (Object.fromEntries(entries) as ImportAnswers) : undefined
}

function readChoices(value: unknown): ImportChoices | undefined {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null) return undefined
  const entries = Object.entries(value)
  return entries.every(([, side]) => side === 'mine' || side === 'file') ? (Object.fromEntries(entries) as ImportChoices) : undefined
}

/** Import et réimport d'un fichier. */
export function addImportRoutes(api: Api, { db, jobs, summary }: ApiTools): void {
  api.get('/trees/:treeId/report', (c) => c.json(readReport(db, c.get('scope')) ?? null))

  // Le corps est le fichier brut. Son nom, qui peut citer une famille, sert seulement à l'affichage.
  api.post('/trees/:treeId/import', async (c) => {
    const fileName = (c.req.query('name') ?? '').trim().slice(0, FILE_NAME_MAX) || 'Fichier sans nom'
    if (c.req.header('content-type') !== 'application/octet-stream' || !c.req.raw.body) {
      return c.json({ error: 'Aucun fichier reçu.' }, 400)
    }
    await jobs.start(c.get('scope'), fileName, Readable.fromWeb(c.req.raw.body as ReadableStream))
    return c.json(summary(c.get('scope')), 202)
  })

  // Points à regarder avant de confirmer un réimport.
  api.get('/trees/:treeId/import/changes', (c) => {
    const kind = MERGE_KINDS.find((one) => one === c.req.query('kind'))
    const from = readId(c.req.query('from') ?? '0')
    if (!kind || from === undefined) return c.json({ error: 'Demande non valide.' }, 400)
    return c.json(jobs.changes(c.get('scope'), kind, from, MERGE_PAGE))
  })

  api.post('/trees/:treeId/import/answers', async (c) => {
    const answers = readAnswers((await readJson(c)).answers)
    if (!answers) return c.json({ error: 'Réponses non valides.' }, 400)
    jobs.answer(c.get('scope'), answers)
    return c.json(summary(c.get('scope')), 202)
  })

  api.post('/trees/:treeId/import/confirm', async (c) => {
    const body = await readJson(c)
    const [answers, choices] = [readAnswers(body.answers), readChoices(body.choices)]
    if (!answers || !choices) return c.json({ error: 'Réponses non valides.' }, 400)
    jobs.confirm(c.get('scope'), answers, choices)
    return c.json(summary(c.get('scope')), 202)
  })

  api.post('/trees/:treeId/import/restore', (c) => {
    const { previous } = summary(c.get('scope'))
    if (!previous) return c.json({ error: 'Il n’y a pas d’état précédent à reprendre.' }, 409)
    jobs.restore(c.get('scope'), previous.fileName)
    return c.json(summary(c.get('scope')), 202)
  })

  api.delete('/trees/:treeId/import', async (c) => {
    await jobs.cancel(c.get('scope'))
    return c.json(summary(c.get('scope')))
  })
}
