import { createHash, randomBytes } from 'node:crypto'
import type { AppDatabase } from '../db/database.ts'
import { saveEmergencyLink } from '../trees/writer/accounts.ts'

export const EMERGENCY_MINUTES = 15

/** La base ne garde que l'empreinte du jeton : la lire ne permet pas de se connecter. */
export const emergencyIdentifier = (token: string): string => `emergency:${createHash('sha256').update(token).digest('hex')}`

/** Crée le lien de secours du propriétaire. Le jeton est après « # » : il n'est jamais envoyé dans une adresse. */
export function createEmergencyLink(db: AppDatabase, publicUrl: string, now = Date.now()): string {
  const token = randomBytes(32).toString('base64url')
  saveEmergencyLink(db, emergencyIdentifier(token), new Date(now + EMERGENCY_MINUTES * 60_000))
  return `${publicUrl}/secours#${token}`
}
