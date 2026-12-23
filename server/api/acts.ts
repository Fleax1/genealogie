import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { readActEdit } from '../../core/edit/act-entry.ts'
import { MAX_ACT_IMAGES } from '../../core/edit/acts.ts'
import { MAX_PHOTO_SIZE } from '../photo-files.ts'
import { readAct, readActs } from '../trees/acts.ts'
import { editActs } from '../trees/writer/edits.ts'
import { readId } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

function readObject(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Actes et sources. */
export function addActRoutes(api: Api, { db, answerEdit, refuseDuringImport, savePhotos }: ApiTools): void {
  // Actes : sources, transcriptions et images, avec les personnes qu'ils citent.
  api.get('/trees/:treeId/acts', compress(), (c) => c.json(readActs(db, c.get('scope'))))
  api.get('/trees/:treeId/acts/:actId', (c) => {
    const id = readId(c.req.param('actId'))
    const act = id === undefined ? undefined : readAct(db, c.get('scope'), id)
    return act ? c.json(act) : c.json({ error: 'Cet acte n’est pas dans l’arbre.' }, 404)
  })
  const actLimit = bodyLimit({ maxSize: MAX_ACT_IMAGES * MAX_PHOTO_SIZE, onError: (c) => c.json({ error: 'Ces images sont trop lourdes. Envoie-les en plusieurs fois.' }, 413) })
  api.post('/trees/:treeId/acts', refuseDuringImport, actLimit, async (c) => {
    const form = await c.req.parseBody({ all: true }).catch(() => ({}) as Record<string, string | File | (string | File)[]>)
    const files = [form.photo ?? []].flat()
    const edit = readActEdit(typeof form.edit === 'string' ? readObject(form.edit) : undefined)
    const { version } = form
    if (!edit || typeof version !== 'string' || files.length > MAX_ACT_IMAGES || !files.every((one) => one instanceof File)) return c.json({ error: 'Cet acte n’est pas valide.' }, 400)
    const images: Uint8Array[] = []
    for (const file of files) images.push(new Uint8Array(await file.arrayBuffer()))
    const outcome = await savePhotos(c.get('scope'), images, (names) => editActs(db, c.get('scope'), version, edit, names))
    return answerEdit(c, outcome, 'L’arbre a changé entre-temps. Vérifie ta saisie, puis enregistre de nouveau.')
  })
}
