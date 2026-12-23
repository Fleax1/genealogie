import { canEdit, canModify, canPropose, isOwner, seesActs, seesProposals, type TreeAccess } from '../../core/sharing/sharing.ts'
import type { AppDatabase } from '../db/database.ts'
import { openTree } from '../trees/access.ts'
import type { Handler } from './tools.ts'

/** Ce qu'un invité peut demander dans un arbre partagé, selon son droit. */
const GUEST_ROUTES: readonly [method: string, path: RegExp, isAllowed: (access: TreeAccess) => boolean][] = [
  ['GET', /^$/, () => true],
  ['GET', /^\/compact$/, () => true],
  ['GET', /^\/people\/\d+$/, () => true],
  ['GET', /^\/media\/\d+\/\d+$/, () => true],
  ['GET', /^\/people\/\d+\/portrait$/, () => true],
  // Seulement les liens entre deux fiches que l'invité voit : server/trees/person-links.ts.
  ['GET', /^\/links$/, () => true],
  ['GET', /^\/export(\/[\w-]+)?$/, ({ canDownload }) => canDownload],
  ['POST', /^\/export$/, ({ canDownload }) => canDownload],
  ['POST', /^\/print$/, ({ canDownload }) => canDownload],
  ['PATCH', /^$/, canEdit],
  ['PUT', /^\/people\/\d+\/exemptions\/\w+$/, canEdit],
  ['DELETE', /^\/people\/\d+\/exemptions\/\w+$/, canEdit],
  ['POST', /^\/exemptions$/, canEdit],
  ['PUT', /^\/places$/, canEdit],
  ['POST', /^\/records\/\d+\/edits$/, canModify],
  ['POST', /^\/relatives$/, canModify],
  ['GET', /^\/acts(\/\d+)?$/, seesActs],
  ['POST', /^\/acts$/, canModify],
  ['POST', /^\/people\/\d+\/(photos|photo-edits|portrait)$/, canModify],
  ['GET', /^\/checks$/, canModify],
  ['POST', /^\/checks$/, canModify],
  ['PUT', /^\/checks\/limits$/, canModify],
  ['GET', /^\/duplicates$/, canModify],
  ['POST', /^\/duplicates$/, canModify],
  ['GET', /^\/merges\/\d+\/\d+$/, canModify],
  ['POST', /^\/merges$/, canModify],
  ['GET', /^\/changes$/, canModify],
  ['POST', /^\/changes\/\d+\/undo$/, canModify],
  ['GET', /^\/proposals$/, seesProposals],
  ['GET', /^\/drafts$/, seesProposals],
  ['GET', /^\/proposals\/\d+\/files\/\d+$/, seesProposals],
  ['POST', /^\/proposals\/\d+\/files$/, canModify],
  ['POST', /^\/proposals$/, canPropose],
  ['POST', /^\/proposals\/withdraw$/, canPropose],
  ['POST', /^\/proposals\/(accept|refuse|\d+\/reopen)$/, canModify],
]

/** Contrôle d'accès de toutes les routes d'un arbre, présentes et à venir. */
export const controlAccess = (db: AppDatabase): Handler => async (c, next) => {
  const id = c.req.param('treeId') ?? ''
  const scope = /^\d{1,15}$/.test(id) ? openTree(db, c.get('userId'), Number(id)) : undefined
  if (!scope) return c.json({ error: 'Cet arbre n’existe pas.' }, 404)
  // Une route qui n'est pas dans la liste reste au propriétaire, celles des lots à venir comprises.
  const path = c.req.path.replace(/^(\/api)?\/trees\/\d+/, '')
  const isAllowed = isOwner(scope) || GUEST_ROUTES.some(([method, pattern, check]) => method === c.req.method && pattern.test(path) && check(scope))
  if (!isAllowed) return c.json({ error: 'Tu n’as pas le droit de faire cela dans cet arbre.' }, 403)
  c.set('scope', scope)
  await next()
}
