import { join } from 'node:path'
import { bodyLimit } from 'hono/body-limit'
import { readLine } from '../../core/edit/edit.ts'
import { readCrop, readPhotoEdit } from '../../core/edit/photos.ts'
import { whenFree } from '../db/database.ts'
import { dataPaths, MEDIA_FOLDER } from '../files.ts'
import { MAX_PHOTO_SIZE } from '../photo-files.ts'
import type { TreeScope } from '../trees/access.ts'
import { readMediaFile, readPortraitFile } from '../trees/person-queries.ts'
import { addPhoto, editPhotos } from '../trees/writer/edits.ts'
import type { EditOutcome } from '../trees/writer/records.ts'
import { readForm, readId, readJson, sendFile } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Photos, portraits et fichiers importés. */
export function addPhotoRoutes(api: Api, { db, dataDir, shields, answerEdit, refuseDuringImport, savePhotos }: ApiTools): void {
  // Photos d'une personne. Le navigateur les a déjà réduites, ce qui retire aussi leur lieu et leur appareil.
  const photoLimit = bodyLimit({ maxSize: MAX_PHOTO_SIZE + 64 * 1024, onError: (c) => c.json({ error: 'Cette photo est trop lourde.' }, 413) })
  const savePhoto = (scope: TreeScope, content: Uint8Array, write: (name: string) => EditOutcome) => savePhotos(scope, [content], ([name]) => write(name!))
  const STALE_PHOTOS = 'Cette fiche a changé entre-temps. Regarde ses photos, puis recommence.'
  api.post('/trees/:treeId/people/:personId/photos', refuseDuringImport, photoLimit, async (c) => {
    const [scope, id, { form, photo }] = [c.get('scope'), readId(c.req.param('personId') ?? ''), await readForm(c)]
    const caption = readLine(form.caption ?? '')
    if (!photo || caption === undefined) return c.json({ error: 'Cette photo n’est pas valide.' }, 400)
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await savePhoto(scope, photo, (name) => addPhoto(db, scope, id, name, caption))
    return answerEdit(c, outcome, STALE_PHOTOS)
  })
  api.post('/trees/:treeId/people/:personId/portrait', refuseDuringImport, photoLimit, async (c) => {
    const [scope, id, { form, photo }] = [c.get('scope'), readId(c.req.param('personId') ?? ''), await readForm(c)]
    const { revision, recordId, left, top, size } = form
    const image = typeof recordId === 'string' ? readId(recordId) : undefined
    const crop = readCrop({ left: Number(left), top: Number(top), size: Number(size) })
    if (!photo || typeof revision !== 'string' || image === undefined || !crop) return c.json({ error: 'Ce portrait n’est pas valide.' }, 400)
    const outcome: EditOutcome = id === undefined ? { state: 'missing' }
      : await savePhoto(scope, photo, (name) => editPhotos(db, scope, id, revision, { kind: 'portrait', recordId: image, name, crop }))
    return answerEdit(c, outcome, STALE_PHOTOS)
  })
  api.post('/trees/:treeId/people/:personId/photo-edits', refuseDuringImport, async (c) => {
    const [scope, id, body] = [c.get('scope'), readId(c.req.param('personId') ?? ''), await readJson(c)]
    const edit = readPhotoEdit(body.edit)
    if (!edit || typeof body.revision !== 'string') return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const { revision } = body
    const outcome: EditOutcome = id === undefined ? { state: 'missing' } : await whenFree(() => editPhotos(db, scope, id, revision, edit))
    return answerEdit(c, outcome, STALE_PHOTOS)
  })
  api.get('/trees/:treeId/people/:personId/portrait', async (c) => {
    const [scope, id] = [c.get('scope'), readId(c.req.param('personId'))]
    const name = id === undefined ? undefined : readPortraitFile(db, scope, id, shields)
    if (name === undefined) return c.json({ error: 'Cette personne n’a pas de portrait.' }, 404)
    return sendFile(c, join(dataPaths(dataDir).photos(scope.treeId), name), `"${name}"`, 'portrait.jpg')
  })

  api.get('/trees/:treeId/media/:recordId/:position', async (c) => {
    const [recordId, position] = [readId(c.req.param('recordId')), readId(c.req.param('position'))]
    const scope = c.get('scope')
    const file = recordId === undefined || position === undefined ? undefined : readMediaFile(db, scope, recordId, position, shields)
    if (!file) return c.json({ error: 'Ce fichier n’est pas dans l’arbre.' }, 404)
    const paths = dataPaths(dataDir)
    const folder = file.folder === null ? paths.photos(scope.treeId) : join(paths.import(scope.treeId, file.folder), MEDIA_FOLDER)
    return sendFile(c, join(folder, file.storedName), `"${file.folder ?? 'photo'}-${file.storedName}"`, file.path)
  })
}
