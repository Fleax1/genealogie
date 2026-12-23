import { join } from 'node:path'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { isFields, isRank, readText } from '../../core/edit/edit.ts'
import { typeOfFile } from '../../core/edit/photos.ts'
import { MAX_PENDING, readProposal, REFUSAL_MAX, type SentProposal } from '../../core/proposals/proposals.ts'
import { canPropose } from '../../core/sharing/sharing.ts'
import { whenFree } from '../db/database.ts'
import { dataPaths } from '../files.ts'
import { ACT_TOO_HEAVY, checkActFile, keepPhotos, MAX_ACT_SIZE } from '../photo-files.ts'
import { readDrafts, readProposalFile, readProposals } from '../trees/proposals.ts'
import { acceptProposals, attachToProposal, contribute, refuseProposals, reopenProposal, withdrawProposals } from '../trees/writer/proposals.ts'
import { readForm, readId, readJson, sendFile } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Propositions de Claude et des proches. */
export function addProposalRoutes(api: Api, { db, dataDir, summary, answerEdit, refuseDuringImport }: ApiTools): void {
  // Propositions de Claude et des proches. Seule une session de l'application les tranche : le jeton de Claude n'ouvre aucune de ces routes.
  api.get('/trees/:treeId/proposals', compress(), (c) => c.json(readProposals(db, c.get('scope'), c.req.query('view') === 'decided' ? 'decided' : 'pending')))
  api.get('/trees/:treeId/drafts', compress(), (c) => c.json(readDrafts(db, c.get('scope'))))
  // Un proche propose. Rien n'entre dans l'arbre : sa proposition rejoint la file.
  api.post('/trees/:treeId/proposals', refuseDuringImport, async (c) => {
    const [scope, body] = [c.get('scope'), await readJson(c)]
    if (!canPropose(scope)) return c.json({ error: 'Tu peux modifier cet arbre directement.' }, 409)
    const [proposal, { replaces }] = [readProposal(body.proposal), body]
    if (!proposal || (replaces !== undefined && !isRank(replaces))) return c.json({ error: 'Cette proposition n’est pas valide.' }, 400)
    const { id, title } = await whenFree(() => contribute(db, scope, proposal, replaces))
    return c.json<SentProposal>({ tree: summary(scope), id, title }, replaces === undefined ? 201 : 200)
  })
  api.post('/trees/:treeId/proposals/withdraw', async (c) => {
    const [scope, { ids }] = [c.get('scope'), await readJson(c)]
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_PENDING || !ids.every(isRank)) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const isDone = canPropose(scope) && (await whenFree(() => withdrawProposals(db, scope, ids as number[])))
    return isDone ? c.json(summary(scope)) : c.json({ error: 'Cette proposition n’est plus en attente.' }, 409)
  })
  api.post('/trees/:treeId/proposals/accept', refuseDuringImport, async (c) => {
    const { proposals: list, correction } = await readJson(c)
    const isValid = Array.isArray(list) && list.length > 0 && list.length <= MAX_PENDING && list.every((one) => isFields(one) && isRank(one.id) && typeof one.revision === 'string')
    if (!isValid) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const outcome = await whenFree(() => acceptProposals(db, c.get('scope'), list as { id: number; revision: string }[], correction))
    if (outcome.state === 'missing') return c.json({ error: 'Cette proposition n’existe plus.' }, 404)
    return answerEdit(c, outcome, 'Cette proposition ou l’arbre a changé entre-temps. Relis-la, puis recommence.')
  })
  api.post('/trees/:treeId/proposals/refuse', async (c) => {
    const { ids, reason = '' } = await readJson(c)
    const refusal = readText(reason, REFUSAL_MAX)?.trim()
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_PENDING || !ids.every(isRank) || refusal === undefined) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const isDone = await whenFree(() => refuseProposals(db, c.get('scope'), ids as number[], refusal))
    return isDone ? c.json(summary(c.get('scope'))) : c.json({ error: 'Cette proposition n’est plus en attente.' }, 409)
  })
  api.post('/trees/:treeId/proposals/:proposalId/reopen', async (c) => {
    const id = readId(c.req.param('proposalId') ?? '')
    const isDone = id !== undefined && (await whenFree(() => reopenProposal(db, c.get('scope'), id)))
    return isDone ? c.json(summary(c.get('scope'))) : c.json({ error: 'Cette proposition n’est plus refusée.' }, 409)
  })

  // Image jointe à une proposition : elle se lit avant la validation, à côté de ce qu'elle prouve.
  api.get('/trees/:treeId/proposals/:proposalId/files/:rank', async (c) => {
    const [scope, id, rank] = [c.get('scope'), readId(c.req.param('proposalId')), readId(c.req.param('rank'))]
    const name = id === undefined || rank === undefined ? undefined : readProposalFile(db, scope, id, rank)
    if (name === undefined) return c.json({ error: 'Ce fichier n’est plus joint à cette proposition.' }, 404)
    return sendFile(c, join(dataPaths(dataDir).photos(scope.treeId), name), `"${name}"`, `acte.${typeOfFile(name)}`)
  })
  const proofLimit = bodyLimit({ maxSize: MAX_ACT_SIZE + 64 * 1024, onError: (c) => c.json({ error: ACT_TOO_HEAVY }, 413) })
  api.post('/trees/:treeId/proposals/:proposalId/files', proofLimit, async (c) => {
    const [scope, id, { photo }] = [c.get('scope'), readId(c.req.param('proposalId') ?? ''), await readForm(c)]
    if (!photo || id === undefined) return c.json({ error: 'Cette image n’est pas valide.' }, 400)
    const total = await keepPhotos({ dataDir, treeId: scope.treeId, check: checkActFile }, [photo], (names) => attachToProposal(db, scope, id, names), (done) => done !== undefined)
    return total === undefined ? c.json({ error: 'Cette proposition n’est plus en attente.' }, 409) : c.json(summary(scope))
  })
}
