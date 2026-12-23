import { readException, readLimits } from '../../core/research/checks.ts'
import { readPair } from '../../core/merge/duplicates.ts'
import { readMerge } from '../../core/merge/merge-people.ts'
import { whenFree } from '../db/database.ts'
import { readMergePreview } from '../trees/merges.ts'
import { readChecks, readDistinct } from '../trees/queries.ts'
import { markCheck, markDistinct, saveCheckLimits } from '../trees/writer/marks.ts'
import { mergeRecords } from '../trees/writer/merges.ts'
import { readJson } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Incohérences, doublons et fusions. */
export function addCheckRoutes(api: Api, { db, answerEdit, refuseDuringImport }: ApiTools): void {
  // Contrôles de cohérence : le navigateur les calcule, le serveur garde les seuils et ce qui est jugé normal.
  api.get('/trees/:treeId/checks', (c) => c.json(readChecks(db, c.get('scope'))))
  api.post('/trees/:treeId/checks', async (c) => {
    const body = await readJson(c)
    const exception = readException(body)
    if (!exception || typeof body.isNormal !== 'boolean') return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const isDone = await whenFree(() => markCheck(db, c.get('scope'), exception, body.isNormal as boolean))
    return isDone ? c.json(readChecks(db, c.get('scope'))) : c.json({ error: 'Cette personne n’est plus dans l’arbre.' }, 404)
  })
  api.put('/trees/:treeId/checks/limits', async (c) => {
    const limits = readLimits(await readJson(c))
    if (!limits) return c.json({ error: 'Un de ces seuils n’est pas valide.' }, 400)
    await whenFree(() => saveCheckLimits(db, c.get('scope'), limits))
    return c.json(readChecks(db, c.get('scope')))
  })

  // Doublons : le navigateur les cherche, le serveur garde les paires jugées différentes et réunit les fiches.
  api.get('/trees/:treeId/duplicates', (c) => c.json({ distinct: readDistinct(db, c.get('scope')) }))
  api.post('/trees/:treeId/duplicates', async (c) => {
    const { personIds, isDistinct } = await readJson(c)
    const pair = readPair(personIds)
    if (!pair || typeof isDistinct !== 'boolean') return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const isDone = await whenFree(() => markDistinct(db, c.get('scope'), pair, isDistinct))
    return isDone ? c.json({ distinct: readDistinct(db, c.get('scope')) }) : c.json({ error: 'Une de ces personnes n’est plus dans l’arbre.' }, 404)
  })
  api.get('/trees/:treeId/merges/:keptId/:otherId', (c) => c.json(readMergePreview(db, c.get('scope'), Number(c.req.param('keptId')), Number(c.req.param('otherId')))))
  api.post('/trees/:treeId/merges', refuseDuringImport, async (c) => {
    const body = await readJson(c)
    const edit = readMerge(body)
    if (!edit || typeof body.version !== 'string') return c.json({ error: 'Cette fusion n’est pas valide.' }, 400)
    const { version } = body
    const outcome = await whenFree(() => mergeRecords(db, c.get('scope'), version, edit))
    return answerEdit(c, outcome, 'L’arbre a changé entre-temps. Relis les deux fiches, puis recommence.')
  })
}
