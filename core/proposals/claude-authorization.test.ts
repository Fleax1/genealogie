import { describe, expect, it } from 'vitest'
import { answerUrl, CLAUDE_CALLBACK, CLAUDE_CLIENT, isSameResource, readAuthorization } from './claude-authorization.ts'

const ORIGIN = 'https://genealogie.example'
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
const valid = {
  response_type: 'code', client_id: CLAUDE_CLIENT, redirect_uri: CLAUDE_CALLBACK, code_challenge: CHALLENGE, code_challenge_method: 'S256',
  resource: `${ORIGIN}/api/mcp`, state: 'état & suite', scope: 'offline_access',
}
const read = (change: Record<string, string | undefined> = {}) => {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries({ ...valid, ...change })) if (value !== undefined) query.set(key, value)
  return readAuthorization(query.toString(), ORIGIN)
}

describe('demande d’autorisation de claude.ai', () => {
  it('accepte une demande complète', () => {
    expect(read()).toEqual({ clientId: CLAUDE_CLIENT, challenge: CHALLENGE, state: 'état & suite' })
    expect(read({ state: undefined, resource: undefined })).toEqual({ clientId: CLAUDE_CLIENT, challenge: CHALLENGE, state: undefined })
    // claude.ai peut aussi se présenter par l'adresse de sa fiche.
    expect(read({ client_id: 'https://claude.ai/oauth/fiche' })).toMatchObject({ clientId: 'https://claude.ai/oauth/fiche' })
  })

  it.each([
    ['un autre client', { client_id: 'autre' }],
    ['un site qui imite claude.ai', { client_id: 'https://claude.ai.example/oauth/fiche' }],
    ['un client caché derrière claude.ai', { client_id: 'https://claude.ai@ailleurs.example/fiche' }],
    ['une autre adresse de retour', { redirect_uri: 'https://ailleurs.example/api/mcp/auth_callback' }],
    ['une adresse de retour presque identique', { redirect_uri: `${CLAUDE_CALLBACK}/` }],
    ['une adresse de retour en http', { redirect_uri: CLAUDE_CALLBACK.replace('https', 'http') }],
    ['le retour local de Claude Code', { redirect_uri: 'http://localhost:3118/callback' }],
    ['l’absence d’adresse de retour', { redirect_uri: undefined }],
    ['l’absence de protection du code', { code_challenge: undefined }],
    ['une protection en clair', { code_challenge_method: 'plain' }],
    ['une protection sans méthode', { code_challenge_method: undefined }],
    ['une protection mal formée', { code_challenge: 'court' }],
    ['un jeton rendu dans l’adresse', { response_type: 'token' }],
    ['un autre serveur', { resource: 'https://ailleurs.example/api/mcp' }],
    ['un état démesuré', { state: 'a'.repeat(5000) }],
  ])('refuse %s', (_label, change) => expect(read(change)).toBeUndefined())

  it('refuse un paramètre donné deux fois', () => {
    const query = new URLSearchParams(valid)
    query.append('redirect_uri', 'https://ailleurs.example/')
    expect(readAuthorization(query.toString(), ORIGIN)).toBeUndefined()
  })

  it('répond toujours à claude.ai, avec son état et l’adresse du site', () => {
    const url = new URL(answerUrl({ state: 'état & suite' }, ORIGIN, { code: 'abc' }))
    expect(url.origin + url.pathname).toBe(CLAUDE_CALLBACK)
    expect(Object.fromEntries(url.searchParams)).toEqual({ code: 'abc', state: 'état & suite', iss: ORIGIN })
    expect(Object.fromEntries(new URL(answerUrl({ state: undefined }, ORIGIN, { error: 'access_denied' })).searchParams)).toEqual({ error: 'access_denied', iss: ORIGIN })
  })

  it('reconnaît sa propre adresse, à la barre finale et à la casse du domaine près', () => {
    expect([`${ORIGIN}/api/mcp`, `${ORIGIN}/api/mcp/`, 'https://GENEALOGIE.example/api/mcp'].map((one) => isSameResource(one, ORIGIN))).toEqual([true, true, true])
    expect([ORIGIN, `${ORIGIN}/api/mcp?x=1`, `${ORIGIN}/api/mcp#x`, `${ORIGIN}/api/autre`, 'texte'].map((one) => isSameResource(one, ORIGIN))).toEqual([false, false, false, false, false])
  })
})
