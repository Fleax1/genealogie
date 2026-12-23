import { compress } from 'hono/compress'
import { readEdit } from '../../core/edit/edit.ts'
import { isPosition } from '../../core/places/gazetteer.ts'
import { isMissingField } from '../../core/research/missing.ts'
import { readNewPerson, readRelativeEdit } from '../../core/edit/relatives.ts'
import { whenFree } from '../db/database.ts'
import { readHistory } from '../trees/history.ts'
import { readCompactTree, readPersonDetails } from '../trees/person-queries.ts'
import { addFirstPerson, editRecord, editRelatives } from '../trees/writer/edits.ts'
import { markField, placeOnMap } from '../trees/writer/marks.ts'
import type { EditOutcome } from '../trees/writer/records.ts'
import { undoChange } from '../trees/writer/undo.ts'
import { readId, readJson } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Fiches : lecture, modification, liens de famille, historique. */
export function addPeopleRoutes(api: Api, { db, shields, jobs, isHidden, answerEdit, refuseDuringImport }: ApiTools): void {
  // Tout l'arbre d'un coup : la réponse est compressée, elle pèse plusieurs mégaoctets sur un grand arbre.
  api.get('/trees/:treeId/compact', compress(), (c) => c.json(readCompactTree(db, c.get('scope'), shields) ?? null))

  api.get('/trees/:treeId/people/:personId', (c) => {
    const id = readId(c.req.param('personId'))
    const details = id === undefined ? undefined : readPersonDetails(db, c.get('scope'), id, shields)
    return details ? c.json(details) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 404)
  })

  // Information ignorée : PUT la marque, DELETE la signale de nouveau.
  api.on(['PUT', 'DELETE'], '/trees/:treeId/people/:personId/exemptions/:field', async (c) => {
    const [id, field] = [readId(c.req.param('personId')), c.req.param('field')]
    if (!isMissingField(field)) return c.json({ error: 'Cette information n’existe pas.' }, 400)
    const isDone = id !== undefined && !isHidden(c.get('scope'), id) && (await whenFree(() => markField(db, c.get('scope'), [id], field, c.req.method === 'PUT')))
    return isDone ? c.body(null, 204) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 404)
  })

  // La même chose pour plusieurs personnes : toutes, ou aucune.
  api.post('/trees/:treeId/exemptions', async (c) => {
    const { field, isMarked, personIds } = await readJson(c)
    const isValid = isMissingField(field) && typeof isMarked === 'boolean' && Array.isArray(personIds) && personIds.length > 0 && personIds.every((id) => Number.isSafeInteger(id))
    if (!isValid) return c.json({ error: 'Cette demande n’est pas comprise.' }, 400)
    const ids = personIds as number[]
    const isDone = !ids.some((id) => isHidden(c.get('scope'), id)) && (await whenFree(() => markField(db, c.get('scope'), ids, field, isMarked)))
    return isDone ? c.body(null, 204) : c.json({ error: 'Une de ces personnes n’est pas dans l’arbre.' }, 404)
  })

  // Position d'un lieu choisie sur la carte. `position` à null rend la position automatique.
  api.put('/trees/:treeId/places', async (c) => {
    const [scope, { place, position, isApproximate = null }] = [c.get('scope'), await readJson(c)]
    if (typeof place !== 'string' || (position !== null && !isPosition(position)) || (isApproximate !== null && typeof isApproximate !== 'boolean')) return c.json({ error: 'Cette position n’est pas valide.' }, 400)
    // Un lieu que seule une personne masquée habite n'existe pas pour cet invité.
    const isKnown = scope.seesLiving || readCompactTree(db, scope, shields)?.places?.includes(place) === true
    const isDone = isKnown && (await whenFree(() => placeOnMap(db, scope, place, position, isApproximate)))
    return isDone ? c.body(null, 204) : c.json({ error: 'Ce lieu n’est pas dans l’arbre.' }, 404)
  })

  // Modifie une personne ou une union.
  api.post('/trees/:treeId/records/:recordId/edits', refuseDuringImport, async (c) => {
    const [id, body] = [readId(c.req.param('recordId') ?? ''), await readJson(c)]
    const edit = readEdit(body.edit)
    if (!edit || typeof body.revision !== 'string') return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const { revision } = body
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await whenFree(() => editRecord(db, c.get('scope'), id, revision, edit))
    return answerEdit(c, outcome, 'Cette fiche a changé entre-temps. Ferme la fenêtre, relis la fiche, puis recommence.')
  })

  // Ajoute, relie, détache ou supprime une personne.
  api.post('/trees/:treeId/relatives', refuseDuringImport, async (c) => {
    const body = await readJson(c)
    const edit = readRelativeEdit(body.edit)
    if (!edit || typeof body.version !== 'string') return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const { version } = body
    const outcome = await whenFree(() => editRelatives(db, c.get('scope'), version, edit))
    return answerEdit(c, outcome, 'L’arbre a changé entre-temps. Vérifie ses liens de famille, puis recommence.')
  })

  // Commence un arbre sans fichier, par une première personne.
  api.post('/trees/:treeId/start', refuseDuringImport, async (c) => {
    const [scope, person] = [c.get('scope'), readNewPerson((await readJson(c)).person)]
    if (!person) return c.json({ error: 'Cette personne n’est pas valide.' }, 400)
    if (person.given === '' && person.surname === '') return c.json({ error: 'Donne au moins un prénom ou un nom de famille.' }, 400)
    await jobs.startEmpty(scope)
    return answerEdit(c, await whenFree(() => addFirstPerson(db, scope, person)), 'Cet arbre contient déjà des personnes.')
  })

  api.get('/trees/:treeId/changes', (c) => {
    const [personId, before] = [readId(c.req.query('person') ?? ''), readId(c.req.query('before') ?? '')]
    return c.json(readHistory(db, c.get('scope'), { personId, before }))
  })
  api.post('/trees/:treeId/changes/:changeId/undo', refuseDuringImport, async (c) => {
    const id = readId(c.req.param('changeId') ?? '')
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await whenFree(() => undoChange(db, c.get('scope'), id))
    return answerEdit(c, outcome, 'Cette fiche a changé depuis. Annule d’abord les changements plus récents.')
  })
}
