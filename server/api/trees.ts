import { readShareBranch } from '../../core/tree/branch.ts'
import { isOwner, isShareRole, readEmail, type ShareInput } from '../../core/sharing/sharing.ts'
import { isTreeColor, isTreeStatus, readTreeName } from '../../core/tree/trees.ts'
import { whenFree } from '../db/database.ts'
import { tidyTreeFiles } from '../files.ts'
import { openAllTrees, openTree } from '../trees/access.ts'
import { readDownloads, readShares } from '../trees/queries.ts'
import { changeShare, inviteGuest, removeShare } from '../trees/writer/shares.ts'
import { createTree, deleteTree, type TreeChange, updateTree } from '../trees/writer/trees.ts'
import { readJson } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Lit les champs présents. undefined si l'un d'eux est invalide. */
function readChange(body: Record<string, unknown>): TreeChange | undefined {
  const change: TreeChange = {}
  if (body.name !== undefined) {
    const name = readTreeName(body.name)
    if (name === undefined) return undefined
    change.name = name
  }
  if (body.color !== undefined) {
    if (!isTreeColor(body.color)) return undefined
    change.color = body.color
  }
  if (body.status !== undefined) {
    if (!isTreeStatus(body.status)) return undefined
    change.status = body.status
  }
  if (body.rootId !== undefined) {
    if (!Number.isSafeInteger(body.rootId)) return undefined
    change.rootId = body.rootId as number
  }
  return change
}

/** Lit les champs présents. undefined si l'un d'eux est invalide. */
function readShareInput({ role, seesLiving, canDownload, branch: asked }: Record<string, unknown>): Partial<ShareInput> | undefined {
  if ((role !== undefined && !isShareRole(role)) || [seesLiving, canDownload].some((one) => one !== undefined && typeof one !== 'boolean')) return undefined
  const branch = asked === undefined || asked === null ? asked : readShareBranch(asked)
  if (asked != null && !branch) return undefined
  return { ...(role !== undefined && { role }), ...(branch !== undefined && { branch }), ...(seesLiving !== undefined && { seesLiving: seesLiving as boolean }), ...(canDownload !== undefined && { canDownload: canDownload as boolean }) }
}

/** Arbres, partages et téléchargements des invités. */
export function addTreeRoutes(api: Api, { db, dataDir, jobs, exports, login, summary, isHidden, ownerOnly }: ApiTools): void {
  api.get('/trees', (c) => c.json(openAllTrees(db, c.get('userId')).map(summary)))

  api.post('/trees', ownerOnly, async (c) => {
    const { name, color, status = 'active' } = readChange(await readJson(c)) ?? {}
    if (name === undefined || color === undefined) return c.json({ error: 'Donne un nom et une couleur à l’arbre.' }, 400)
    const id = await whenFree(() => createTree(db, c.get('userId'), { name, color, status }))
    return c.json(summary(openTree(db, c.get('userId'), id)!), 201)
  })

  api.get('/trees/:treeId', (c) => c.json(summary(c.get('scope'))))

  api.patch('/trees/:treeId', async (c) => {
    const change = readChange(await readJson(c))
    if (!change || Object.keys(change).length === 0) return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const scope = c.get('scope')
    if (!isOwner(scope) && Object.keys(change).some((key) => key !== 'rootId')) return c.json({ error: 'Seul le propriétaire peut changer cela.' }, 403)
    // Même réponse que pour une personne absente : rien n'est dit de plus.
    const isDone = !isHidden(scope, change.rootId) && (await whenFree(() => updateTree(db, scope, change)))
    return isDone ? c.json(summary(scope)) : c.json({ error: 'Cette personne n’est pas dans l’arbre.' }, 400)
  })

  api.delete('/trees/:treeId', async (c) => {
    const scope = c.get('scope')
    await jobs.cancel(scope)
    await exports.discard(scope.treeId)
    await whenFree(() => deleteTree(db, scope))
    await tidyTreeFiles(dataDir, scope.treeId, { folders: [], photos: new Set(), canRestore: false })
    return c.body(null, 204)
  })

  // Partage. Sans connexion, personne d'autre ne peut ouvrir l'application : rien à partager.
  api.use('/trees/:treeId/shares/*', async (c, next) => {
    if (login.mode === 'local') return c.json({ error: 'Le partage se règle dans l’application en ligne.' }, 409)
    await next()
  })
  api.get('/trees/:treeId/shares', (c) => c.json(readShares(db, c.get('scope'))))
  api.post('/trees/:treeId/shares', async (c) => {
    const body = await readJson(c)
    const [email, input] = [readEmail(body.email), readShareInput(body)]
    if (email === undefined) return c.json({ error: 'Cette adresse n’est pas valide.' }, 400)
    if (input?.role === undefined || input.seesLiving === undefined) return c.json({ error: 'Ce droit n’est pas valide.' }, 400)
    // Sans réponse, le téléchargement reste fermé : un fichier emporté ne se reprend pas.
    const { role, seesLiving, canDownload = false, branch = null } = input
    const isDone = await whenFree(() => inviteGuest(db, c.get('scope'), email, { role, seesLiving, canDownload, branch }))
    return isDone ? c.json(readShares(db, c.get('scope')), 201) : c.json({ error: 'C’est ton adresse : tu as déjà accès à cet arbre.' }, 400)
  })
  api.patch('/trees/:treeId/shares/:userId', async (c) => {
    const change = readShareInput(await readJson(c))
    if (!change || Object.keys(change).length === 0) return c.json({ error: 'Ce changement n’est pas valide.' }, 400)
    const isDone = await whenFree(() => changeShare(db, c.get('scope'), c.req.param('userId'), change))
    return isDone ? c.json(readShares(db, c.get('scope'))) : c.json({ error: 'Cette personne n’a plus accès à cet arbre.' }, 404)
  })
  api.delete('/trees/:treeId/shares/:userId', async (c) => {
    const isDone = await whenFree(() => removeShare(db, c.get('scope'), c.req.param('userId')))
    return isDone ? c.json(readShares(db, c.get('scope'))) : c.json({ error: 'Cette personne n’a plus accès à cet arbre.' }, 404)
  })

  api.get('/trees/:treeId/downloads', (c) => c.json(readDownloads(db, c.get('scope'))))
}
