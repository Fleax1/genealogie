import type { BackupReport } from '../../core/sharing/account.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** 2 h en temps universel : 3 h ou 4 h du matin en France. */
export const BACKUP_HOUR = 2
export const RETRY_DELAY = HOUR
/** Au-delà, la surveillance donne l'alerte. La marge couvre une sauvegarde longue ou une mise à jour. */
export const LATE_AFTER = 26 * HOUR
/** Copies gardées ici. Le NAS prend la suite et garde l'historique. */
export const KEPT_ARCHIVES = 2

/** Vrai si aucune sauvegarde n'a été faite depuis la dernière échéance. Un arrêt pendant la nuit est donc rattrapé. */
export function isBackupDue(now: number, lastBackupAt: number | null, lastAttemptAt: number | null): boolean {
  if (lastAttemptAt !== null && now - lastAttemptAt < RETRY_DELAY) return false
  const today = Math.floor(now / DAY) * DAY + BACKUP_HOUR * HOUR
  const deadline = today <= now ? today : today - DAY
  return lastBackupAt === null || lastBackupAt < deadline
}

export function reportBackup(now: number, lastBackupAt: number | null, hasFailed: boolean): BackupReport {
  const isLate = lastBackupAt === null || now - lastBackupAt > LATE_AFTER
  return { status: hasFailed ? 'failed' : isLate ? 'late' : 'ok', lastBackupAt }
}

const NAME = /^genealogie-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.tar\.gz\.age$/

export const archiveName = (time: number): string =>
  `genealogie-${new Date(time).toISOString().slice(0, 19).replaceAll(':', '-')}Z.tar.gz.age`

/** Date d'une archive d'après son nom, ou undefined si ce n'en est pas une. */
export function archiveTime(name: string): number | undefined {
  const [, day, hours, minutes, seconds] = NAME.exec(name) ?? []
  return day ? Date.parse(`${day}T${hours}:${minutes}:${seconds}Z`) : undefined
}

/** Archives d'un dossier, de la plus récente à la plus ancienne. */
export const sortArchives = (names: readonly string[]): string[] =>
  names.filter((name) => archiveTime(name) !== undefined).toSorted().reverse()
