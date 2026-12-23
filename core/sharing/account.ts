/** Réponse de `/api/session`, lisible sans être connecté. */
export interface SessionInfo {
  /** « local » : l'application tourne sur l'ordinateur du propriétaire, sans connexion. */
  mode: 'local' | 'google'
  isSignedIn: boolean
  /** A son propre espace : il crée des arbres et invite. Faux pour un simple invité. */
  isOwner: boolean
}

export interface Device {
  id: string
  /** Navigateur et système, ou texte vide s'ils ne sont pas reconnus. */
  label: string
  signedInAt: number
  isCurrent: boolean
}

export interface AccountInfo {
  email: string
  devices: Device[]
  /** Ce qui suit est réservé aux adresses réglées sur le serveur. */
  authorized: AuthorizedAccount[] | null
  contact: Contact | null
  backup: BackupReport | null
}

/** Compte Google qui a ses propres arbres. */
export interface AuthorizedAccount {
  email: string
  /** Faux pour une adresse réglée sur le serveur. */
  isRemovable: boolean
}

/** Réponse de `/api/contact`, publique. */
export interface Contact {
  name: string
  email: string
}
export const CONTACT_NAME_MAX = 100

/** Réponse de `/api/health/backup`, lue par la surveillance. */
export interface BackupReport {
  /** « late » : la dernière sauvegarde est trop ancienne ou absente. « failed » : le dernier essai a échoué. */
  status: 'ok' | 'late' | 'failed'
  lastBackupAt: number | null
}

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(e|A|iOS)?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\b(Firefox|FxiOS)\//, 'Firefox'],
  [/\b(Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
]
const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b/, 'iPhone'],
  [/\biPad\b/, 'iPad'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b/, 'Mac'],
  [/\bLinux\b/, 'Linux'],
]
const find = (list: [RegExp, string][], text: string) => list.find(([pattern]) => pattern.test(text))?.[1]

/** « Chrome sur Windows », d'après l'en-tête User-Agent. */
export function describeDevice(userAgent: string): string {
  const [browser, system] = [find(BROWSERS, userAgent), find(SYSTEMS, userAgent)]
  return browser && system ? `${browser} sur ${system}` : (browser ?? system ?? '')
}
