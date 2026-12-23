import { compress } from 'hono/compress'
import { type CopyPreview, readCopyInput } from '../../core/merge/copy-people.ts'
import { readLinkChange } from '../../core/merge/same-person.ts'
import { isOwner } from '../../core/sharing/sharing.ts'
import { whenFree } from '../db/database.ts'
import { keepCopies } from '../photo-files.ts'
import { openTree } from '../trees/access.ts'
import { readCopy } from '../trees/copies.ts'
import { readLinks } from '../trees/person-links.ts'
import { readVersion } from '../trees/queries.ts'
import { copyPeople } from '../trees/writer/copies.ts'
import { linkPeople } from '../trees/writer/person-links.ts'
import { readJson } from './requests.ts'
import type { Api, ApiContext, ApiTools } from './tools.ts'

/** Ce qui relie deux arbres : même personne et copie. */
export function addLinkRoutes(api: Api, { db, dataDir, jobs, shields, answerEdit, refuseDuringImport }: ApiTools): void {
  // Même personne dans deux arbres. Seul le propriétaire des deux arbres relie ; une fiche ou un arbre fermé répond comme s'il n'existait pas.
  api.get('/trees/:treeId/links', compress(), (c) => c.json(readLinks(db, c.get('scope'), shields)))
  api.post('/trees/:treeId/links', async (c) => {
    const [scope, change] = [c.get('scope'), readLinkChange(await readJson(c))]
    if (!change || change.otherTreeId === scope.treeId) return c.json({ error: 'Cette demande n’est pas valide.' }, 400)
    const other = openTree(db, scope.userId, change.otherTreeId)
    if (!other || !isOwner(other)) return c.json({ error: 'Cet arbre n’existe pas.' }, 404)
    const isDone = await whenFree(() => linkPeople(db, scope, change.personId, other, change.otherId, change.state))
    return isDone ? c.json(readLinks(db, scope, shields)) : c.json({ error: 'Une de ces personnes n’est plus dans son arbre.' }, 404)
  })

  // Copie vers un autre arbre. L'arbre de l'adresse est seulement lu : c'est l'autre qui change. Réservée au propriétaire des deux.
  const readCopyRequest = async (c: ApiContext) => {
    const [scope, input] = [c.get('scope'), readCopyInput(await readJson(c))]
    if (!input || input.otherTreeId === scope.treeId) return { refusal: c.json({ error: 'Cette copie n’est pas valide.' }, 400) }
    const other = openTree(db, scope.userId, input.otherTreeId)
    if (!other || !isOwner(other)) return { refusal: c.json({ error: 'Cet arbre n’existe pas.' }, 404) }
    const job = jobs.get(other)
    if (job && job.state !== 'failed') return { refusal: c.json({ error: 'Un import est en cours pour cet arbre. Termine-le ou annule-le avant d’y copier quelqu’un.' }, 409) }
    const copy = await readCopy(db, dataDir, scope, other, input)
    return copy ? { scope, other, input, copy } : { refusal: c.json({ error: 'Un des deux arbres a changé entre-temps. Relis ce qui sera copié, puis recommence.' }, 409) }
  }
  api.post('/trees/:treeId/copies/preview', async (c) => {
    const request = await readCopyRequest(c)
    return request.refusal ?? c.json<CopyPreview>(request.copy.preview)
  })
  api.post('/trees/:treeId/copies', refuseDuringImport, async (c) => {
    const request = await readCopyRequest(c)
    if (request.refusal) return request.refusal
    const { scope, other, copy: { files: { files, nameFile } } } = request
    let { input } = request
    if (input.otherVersion === '') {
      await jobs.startEmpty(other)
      input = { ...input, otherVersion: readVersion(db, other) ?? '' }
    }
    const outcome = await keepCopies({ dataDir, treeId: other.treeId }, files, () => copyPeople(db, scope, other, input, nameFile), ({ state }) => state === 'done')
    return answerEdit(c, outcome, 'Un des deux arbres a changé entre-temps. Relis ce qui sera copié, puis recommence.', other)
  })
}
