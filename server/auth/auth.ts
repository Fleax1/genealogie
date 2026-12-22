import { APIError, createAuthEndpoint } from 'better-auth/api'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { setSessionCookie } from 'better-auth/cookies'
import { betterAuth } from 'better-auth/minimal'
import * as z from 'zod'
import type { GoogleAccess } from '../config.ts'
import type { AppDatabase } from '../db/database.ts'
import { accounts, sessions, users, verifications } from '../db/schema.ts'
import { emergencyIdentifier } from './emergency.ts'

const SESSION_DAYS = 30

/** Adresses servies par Better Auth. Toutes les autres sont refusées, même si une version future en ajoute. */
export const AUTH_ROUTES = [
  ['POST', '/auth/sign-in/social'],
  ['GET', '/auth/callback/google'],
  ['POST', '/auth/sign-out'],
  ['POST', '/auth/emergency'],
] as const

/** Ouvre une session avec le lien de secours créé par server/auth/emergency-link.ts. */
const emergencyAccess = {
  id: 'emergency-access',
  endpoints: {
    emergency: createAuthEndpoint('/emergency', { method: 'POST', body: z.object({ token: z.string().max(200) }) }, async (ctx) => {
      const { internalAdapter } = ctx.context
      // La lecture efface le lien : il ne sert qu'une fois, même demandé deux fois en même temps.
      const link = await internalAdapter.consumeVerificationValue(emergencyIdentifier(ctx.body.token))
      const owner = link && (await internalAdapter.findUserById(link.value))
      if (!owner) throw new APIError('UNAUTHORIZED', { message: 'Lien refusé' })
      const session = await internalAdapter.createSession(owner.id)
      await setSessionCookie(ctx, { session, user: owner })
      return ctx.json({ status: true })
    }),
  },
}

export function createAuth(db: AppDatabase, access: GoogleAccess) {
  return betterAuth({
    baseURL: access.publicUrl,
    basePath: '/api/auth',
    secret: access.sessionSecret,
    trustedOrigins: [access.publicUrl],
    // Seules les tables de la connexion lui sont données : il ne peut pas toucher aux arbres.
    database: drizzleAdapter(db, {
      provider: 'sqlite',
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    socialProviders: {
      google: {
        clientId: access.clientId,
        clientSecret: access.clientSecret,
        // Le compte du propriétaire existe déjà. Personne d'autre ne peut en créer un.
        disableSignUp: true,
        prompt: 'select_account',
      },
    },
    account: { updateAccountOnSignIn: false },
    // Sans prolongation, vérifier une session ne modifie jamais la base : un import en cours ne gêne pas.
    session: { expiresIn: SESSION_DAYS * 24 * 3600, disableSessionRefresh: true, cookieCache: { enabled: false } },
    databaseHooks: {
      account: {
        create: {
          // Seul l'identifiant du compte Google est utile. Ses jetons ne sont pas gardés.
          before: (account) =>
            Promise.resolve({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } }),
        },
      },
    },
    plugins: [emergencyAccess],
    advanced: {
      cookiePrefix: 'genealogie',
      useSecureCookies: access.publicUrl.startsWith('https:'),
      // Valeur par défaut, écrite ici parce que Better Auth coupe ces contrôles pendant les tests.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    onAPIError: { errorURL: `${access.publicUrl}/` },
    telemetry: { enabled: false },
    // Ses messages peuvent contenir une adresse ou une requête : seul leur niveau est journalisé.
    logger: { level: 'error', log: (level) => console.error(`Connexion : ${level}`) },
  })
}

export type Auth = ReturnType<typeof createAuth>
