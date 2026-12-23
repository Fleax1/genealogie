import { compress } from 'hono/compress'
import { readCase } from '../../core/research/cases.ts'
import { isRank } from '../../core/edit/edit.ts'
import { readReading } from '../../core/research/journal.ts'
import { whenFree } from '../db/database.ts'
import { readCases, readCitations, readJournal } from '../trees/queries.ts'
import { deleteCase, deleteReading, openCase, saveCase, saveReading } from '../trees/writer/research.ts'
import { readId, readJson } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Journal de recherche et dossiers d’énigme. */
export function addResearchRoutes(api: Api, { db }: ApiTools): void {
  // Journal de recherche : privé, donc absent de GUEST_ROUTES. Chaque écriture rend le journal entier.
  const GONE = 'Cette lecture n’est plus dans le journal.'
  const INVALID = 'Cette lecture n’est pas valide.'
  api.get('/trees/:treeId/readings', compress(), (c) => c.json(readJournal(db, c.get('scope'))))
  api.post('/trees/:treeId/readings', async (c) => {
    const reading = readReading(await readJson(c))
    if (!reading) return c.json({ error: INVALID }, 400)
    await whenFree(() => saveReading(db, c.get('scope'), reading))
    return c.json(readJournal(db, c.get('scope')), 201)
  })
  api.put('/trees/:treeId/readings/:readingId', async (c) => {
    const [id, reading] = [readId(c.req.param('readingId')), readReading(await readJson(c))]
    if (!reading) return c.json({ error: INVALID }, 400)
    const isDone = id !== undefined && (await whenFree(() => saveReading(db, c.get('scope'), reading, id)))
    return isDone ? c.json(readJournal(db, c.get('scope'))) : c.json({ error: GONE }, 404)
  })
  api.delete('/trees/:treeId/readings/:readingId', async (c) => {
    const id = readId(c.req.param('readingId'))
    const isDone = id !== undefined && (await whenFree(() => deleteReading(db, c.get('scope'), id)))
    return isDone ? c.json(readJournal(db, c.get('scope'))) : c.json({ error: GONE }, 404)
  })

  // Dossiers d'énigme : privés eux aussi, comme les témoins de tout l'arbre. Chaque écriture rend tous les dossiers.
  const NO_CASE = 'Ce dossier n’existe plus.'
  const BAD_CASE = 'Ce dossier n’est pas valide.'
  api.get('/trees/:treeId/citations', compress(), (c) => c.json(readCitations(db, c.get('scope'))))
  api.get('/trees/:treeId/cases', compress(), (c) => c.json(readCases(db, c.get('scope'))))
  api.post('/trees/:treeId/cases', async (c) => {
    const input = readCase(await readJson(c))
    if (!input) return c.json({ error: BAD_CASE }, 400)
    const id = await whenFree(() => openCase(db, c.get('scope'), input))
    return c.json({ id, cases: readCases(db, c.get('scope')) }, 201)
  })
  api.put('/trees/:treeId/cases/:caseId', async (c) => {
    const [id, body] = [readId(c.req.param('caseId')), await readJson(c)]
    const [input, { revision }] = [readCase(body), body]
    if (!input || !isRank(revision)) return c.json({ error: BAD_CASE }, 400)
    const outcome = id === undefined ? 'missing' : await whenFree(() => saveCase(db, c.get('scope'), id, revision, input))
    if (outcome === 'missing') return c.json({ error: NO_CASE }, 404)
    if (outcome === 'stale') return c.json({ error: 'Ce dossier a changé entre-temps. Vérifie ta saisie, puis enregistre de nouveau.' }, 409)
    return c.json(readCases(db, c.get('scope')))
  })
  api.delete('/trees/:treeId/cases/:caseId', async (c) => {
    const id = readId(c.req.param('caseId'))
    const isDone = id !== undefined && (await whenFree(() => deleteCase(db, c.get('scope'), id)))
    return isDone ? c.json(readCases(db, c.get('scope'))) : c.json({ error: NO_CASE }, 404)
  })
}
