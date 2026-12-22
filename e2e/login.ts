import { request } from '@playwright/test'
import { STATE_FILE } from './online.ts'

/** Ouvre une session avec un lien de secours, pour tester une application réglée comme en ligne. */
export default async function login() {
  const link = new URL(process.env.LOGIN_LINK ?? '')
  const context = await request.newContext({ baseURL: link.origin, extraHTTPHeaders: { origin: link.origin } })
  const response = await context.post('/api/auth/emergency', { data: { token: link.hash.slice(1) } })
  if (!response.ok()) throw new Error('Lien de secours refusé : il a déjà servi ou a expiré.')
  await context.storageState({ path: STATE_FILE })
  await context.dispose()
}
