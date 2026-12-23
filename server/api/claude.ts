import { bodyLimit } from 'hono/body-limit'
import { readAuthorization } from '../../core/proposals/claude-authorization.ts'
import { MAX_CLAUDE_LINKS, type NewClaudeLink, readClaudeTrees, readLinkName } from '../../core/proposals/claude-link.ts'
import { hashToken, newToken, registerClient } from '../claude/authorization.ts'
import { ClaudeFiles } from '../claude/files.ts'
import { createClaudeDoor } from '../claude/link.ts'
import { whenFree } from '../db/database.ts'
import { ACT_TOO_HEAVY, MAX_ACT_SIZE } from '../photo-files.ts'
import { readClaudeLinks } from '../trees/queries.ts'
import { changeClaudeLink, claudeLinkObstacle, createClaudeLink, revokeClaudeLink } from '../trees/writer/claude-links.ts'
import { readJson } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Une demande de jeton ou d'enregistrement tient largement dans cette taille. */
const MAX_OAUTH_BODY = 16 * 1024

/** Porte de Claude, ouverte par son jeton et non par une session. */
export function addClaudeDoor(api: Api, { db, dataDir, shields, login, download, authorizations }: ApiTools): void {
  // Claude, avec son jeton. Hors des sessions : ni l'un ni l'autre n'ouvre la porte de l'autre.
  const claudeFiles = new ClaudeFiles(db, dataDir, (address) => download(address))
  const claudeDoor = createClaudeDoor(db, shields, claudeFiles, login.mode === 'google' ? login.publicUrl : undefined)
  api.all('/mcp', (c) => claudeDoor(c.req.raw))
  // Claude envoie ici un fichier de son espace de travail. L'adresse elle-même est la clé : elle ne sert qu'à un fichier.
  api.put('/claude-files/:token', bodyLimit({ maxSize: MAX_ACT_SIZE, onError: (c) => c.json({ error: ACT_TOO_HEAVY }, 413) }), async (c) => {
    const { status, body } = await claudeFiles.receive(c.req.param('token') ?? '', new Uint8Array(await c.req.arrayBuffer()))
    return c.json(body, status)
  })
  // claude.ai demande et renouvelle ses jetons. Il ne peut rien obtenir sans un code accepté par le propriétaire.
  if (authorizations) {
    const oauthLimit = bodyLimit({ maxSize: MAX_OAUTH_BODY, onError: (c) => c.json({ error: 'invalid_request' }, 413) })
    api.post('/oauth/register', oauthLimit, async (c) => {
      const { status, body } = registerClient(await readJson(c))
      return c.json(body, status)
    })
    api.post('/oauth/token', oauthLimit, async (c) => {
      const isForm = /^application\/x-www-form-urlencoded\b/i.test(c.req.header('content-type') ?? '')
      const { status, body } = await authorizations.answer(isForm ? await c.req.text() : '')
      return c.json(body, status)
    })
  }
}

/** Connexions de Claude, réglées par leur propriétaire. */
export function addClaudeRoutes(api: Api, { db, login, authorizations, ownerOnly }: ApiTools): void {
  // Connexions de Claude. Le jeton n'apparaît que dans la réponse à la création.
  const FULL = `Tu as déjà ${MAX_CLAUDE_LINKS} connexions. Coupes-en une avant d’en créer une autre.`
  api.use('/claude', ownerOnly)
  api.use('/claude/*', ownerOnly)
  api.get('/claude', (c) => c.json(readClaudeLinks(db, c.get('userId'))))
  api.post('/claude', async (c) => {
    const [userId, body] = [c.get('userId'), await readJson(c)]
    const [name, trees] = [readLinkName(body.name), readClaudeTrees(body.trees)]
    if (name === undefined || !trees) return c.json({ error: 'Donne un nom à cette connexion et choisis au moins un arbre.' }, 400)
    const token = newToken()
    const outcome = await whenFree(() => createClaudeLink(db, userId, { name, trees }, hashToken(token)))
    if (outcome === 'full') return c.json({ error: FULL }, 409)
    if (outcome === 'refused') return c.json({ error: 'Un de ces arbres n’existe pas.' }, 404)
    return c.json<NewClaudeLink>({ token, links: readClaudeLinks(db, userId) }, 201)
  })
  // Réponse à la page d'autorisation de claude.ai. Le serveur relit la demande : la page a pu être ouverte par n'importe qui.
  if (authorizations && login.mode === 'google') {
    api.post('/claude/authorization', async (c) => {
      const [userId, body] = [c.get('userId'), await readJson(c)]
      const [name, trees] = [readLinkName(body.name), readClaudeTrees(body.trees)]
      const request = typeof body.query === 'string' ? readAuthorization(body.query, login.publicUrl) : undefined
      if (!request) return c.json({ error: 'Cette demande ne vient pas de claude.ai, ou elle est incomplète. Recommence depuis Claude.' }, 400)
      if (name === undefined || !trees) return c.json({ error: 'Donne un nom à cette connexion et choisis au moins un arbre.' }, 400)
      const obstacle = claudeLinkObstacle(db, userId, trees)
      if (obstacle === 'full') return c.json({ error: FULL }, 409)
      if (obstacle === 'refused') return c.json({ error: 'Un de ces arbres n’existe pas.' }, 404)
      return c.json({ url: authorizations.accept(userId, { name, trees }, request) })
    })
  }
  api.patch('/claude/:linkId', async (c) => {
    const trees = readClaudeTrees((await readJson(c)).trees)
    if (!trees) return c.json({ error: 'Choisis au moins un arbre, ou coupe la connexion.' }, 400)
    const isDone = await whenFree(() => changeClaudeLink(db, c.get('userId'), c.req.param('linkId'), trees))
    return isDone ? c.json(readClaudeLinks(db, c.get('userId'))) : c.json({ error: 'Cette connexion ou un de ces arbres n’existe plus.' }, 404)
  })
  api.delete('/claude/:linkId', async (c) => {
    const isDone = await whenFree(() => revokeClaudeLink(db, c.get('userId'), c.req.param('linkId')))
    return isDone ? c.json(readClaudeLinks(db, c.get('userId'))) : c.json({ error: 'Cette connexion est déjà coupée.' }, 404)
  })
}
