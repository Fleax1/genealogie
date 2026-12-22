import { APIError, createAuthEndpoint } from 'better-auth/api'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { setSessionCookie } from 'better-auth/cookies'
import { betterAuth } from 'better-auth/minimal'
import * as z from 'zod'
import type { GoogleAccess } from '../config.ts'
import type { AppDatabase } from '../db/database.ts'
import { accounts, sessions, users, verifications } from '../db/schema.ts'
import { hasGoogleAccount, hasOpenInvitation, readOwnerEmails, readUserByEmail } from '../trees/queries.ts'
import { emergencyIdentifier } from './emergency.ts'

const SESSION_DAYS = 30

/** Refus qui reviennent dans l'adresse de la page, après Google. */
export const REFUSALS = { notInvited: 'not_invited', alreadyUsed: 'account_in_use' } as const

/** Adresses servies par Better Auth. Toutes les autres sont refusées, même si une version future en ajoute. */
export const AUTH_ROUTES = [
  ['POST', '/auth/sign-in/social'],
  ['GET', '/auth/callback/google'],
  ['POST', '/auth/sign-out'],
  ['POST', '/auth/emergency'],
] as const

/**
 * Contrôle à la première connexion d'un compte Google, seul moment où l'adresse compte. Ensuite, il est reconnu par son
 * identifiant stable. Un compte Google ouvre un seul compte de l'application, et inversement.
 */
function refuseFirstSignIn(db: AppDatabase, userId: string, email: string | undefined): string | undefined {
  if (email === undefined) return REFUSALS.notInvited
  // Un autre compte Google qui porterait la même adresse n'entre pas.
  if (readUserByEmail(db, email)?.id !== userId || hasGoogleAccount(db, userId)) return REFUSALS.alreadyUsed
  return readOwnerEmails(db).includes(email) || hasOpenInvitation(db, userId) ? undefined : REFUSALS.notInvited
}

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
        // Les comptes de OWNER_EMAIL et ceux des invités existent d'avance. Personne ne peut en créer un.
        disableSignUp: true,
        prompt: 'select_account',
        getAccountFields: (_tokens, { email }) => ({ email: email?.toLowerCase() }),
      },
    },
    account: {
      updateAccountOnSignIn: false,
      additionalFields: { email: { type: 'string', required: false } },
    },
    user: {
      validateUserInfo: ({ user, source }) => {
        if (source.action === 'sign-in') return undefined
        const error = source.action === 'link-account' && user.id ? refuseFirstSignIn(db, user.id, user.email?.toLowerCase()) : REFUSALS.notInvited
        return error === undefined ? undefined : { error }
      },
    },
    // Sans prolongation, vérifier une session ne modifie jamais la base : un import en cours ne gêne pas.
    session: { expiresIn: SESSION_DAYS * 24 * 3600, disableSessionRefresh: true, cookieCache: { enabled: false } },
    databaseHooks: {
      session: {
        // L'adresse IP ne sert à rien ici : elle n'est pas gardée.
        create: { before: (session) => Promise.resolve({ data: { ...session, ipAddress: null } }) },
      },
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
    onAPIError: { errorURL: `${access.publicUrl}/connexion` },
    telemetry: { enabled: false },
    // Ses messages peuvent contenir une adresse ou une requête : seul leur niveau est journalisé.
    logger: { level: 'error', log: (level) => console.error(`Connexion : ${level}`) },
  })
}

export type Auth = ReturnType<typeof createAuth>
