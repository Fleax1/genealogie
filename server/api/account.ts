import { type AccountInfo, CONTACT_NAME_MAX } from '../../core/sharing/account.ts'
import { readEmail } from '../../core/sharing/sharing.ts'
import { whenFree } from '../db/database.ts'
import { hasOwnSpace, isAdmin, readAccount, readAuthorizedAccounts, readContact } from '../trees/queries.ts'
import { authorizeAccount, deleteGuest, revokeSessions, saveContact, withdrawAccount } from '../trees/writer/accounts.ts'
import { readJson } from './requests.ts'
import type { Api, ApiTools } from './tools.ts'

/** Compte connecté, comptes autorisés, appareils. */
export function addAccountRoutes(api: Api, { db, login, backups, adminOnly }: ApiTools): void {
  api.get('/account', (c) => {
    const sessionId = c.get('sessionId')
    if (sessionId === undefined) return c.json({ error: 'Il n’y a pas de compte sans connexion.' }, 404)
    const userId = c.get('userId')
    const account = readAccount(db, userId, sessionId)
    if (!isAdmin(db, userId)) return c.json<AccountInfo>({ ...account, authorized: null, contact: null, backup: null })
    return c.json<AccountInfo>({ ...account, authorized: readAuthorizedAccounts(db), contact: readContact(db), backup: backups?.report() ?? null })
  })
  // Un invité peut partir de lui-même.
  api.delete('/account', async (c) => {
    if (hasOwnSpace(db, c.get('userId'))) return c.json({ error: 'Le compte du propriétaire ne se supprime pas.' }, 403)
    await whenFree(() => deleteGuest(db, c.get('userId')))
    return c.body(null, 204)
  })
  if (login.mode === 'google') {
    api.post('/account/authorized', adminOnly, async (c) => {
      const email = readEmail((await readJson(c)).email)
      if (email === undefined) return c.json({ error: 'Cette adresse n’est pas valide.' }, 400)
      const isDone = await whenFree(() => authorizeAccount(db, email))
      return isDone ? c.json(readAuthorizedAccounts(db), 201) : c.json({ error: 'Cette adresse est déjà autorisée.' }, 409)
    })
    api.delete('/account/authorized/:email', adminOnly, async (c) => {
      const isDone = await whenFree(() => withdrawAccount(db, c.req.param('email') ?? ''))
      return isDone ? c.json(readAuthorizedAccounts(db)) : c.json({ error: 'Cette adresse ne peut pas être retirée ici.' }, 409)
    })
  }
  api.put('/account/contact', adminOnly, async (c) => {
    const body = await readJson(c)
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const email = body.email === '' ? '' : readEmail(body.email)
    if (name.length > CONTACT_NAME_MAX || email === undefined) return c.json({ error: 'Ce nom ou cette adresse n’est pas valide.' }, 400)
    await whenFree(() => saveContact(db, { name, email }))
    return c.body(null, 204)
  })
  // Déconnecte un appareil, ou tous les autres que celui en cours.
  api.delete('/account/devices/:id', async (c) => {
    const isDone = await whenFree(() => revokeSessions(db, c.get('userId'), { id: c.req.param('id') }))
    return isDone ? c.body(null, 204) : c.json({ error: 'Cet appareil n’est plus connecté.' }, 404)
  })
  api.delete('/account/devices', async (c) => {
    const sessionId = c.get('sessionId')
    if (sessionId !== undefined) await whenFree(() => revokeSessions(db, c.get('userId'), { except: sessionId }))
    return c.body(null, 204)
  })
}
