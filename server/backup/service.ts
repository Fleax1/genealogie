import { execFile } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { BackupReport } from '../../core/sharing/account.ts'
import type { BackupConfig } from '../config.ts'
import { archiveTime, isBackupDue, reportBackup, sortArchives } from './schedule.ts'

const CHECK_DELAY = 5 * 60_000

/** Lance la sauvegarde de chaque nuit et répond à la surveillance. */
export class BackupService {
  readonly #folder: string
  readonly #run: () => Promise<void>
  #lastAttemptAt: number | null = null
  #hasFailed = false
  #timer: NodeJS.Timeout | undefined
  #current: Promise<void> | undefined

  constructor({ folder }: BackupConfig, run: () => Promise<void> = runInProcess) {
    this.#folder = folder
    this.#run = run
  }

  /** Date de la dernière archive, lue sur le disque : elle reste juste après un redémarrage. */
  #lastBackupAt(): number | null {
    try {
      const [latest] = sortArchives(readdirSync(this.#folder))
      return latest === undefined ? null : (archiveTime(latest) ?? null)
    } catch {
      return null
    }
  }

  report(now = Date.now()): BackupReport {
    return reportBackup(now, this.#lastBackupAt(), this.#hasFailed)
  }

  /** Fait la sauvegarde si l'heure est venue. */
  check(now = Date.now()): Promise<void> {
    if (this.#current) return this.#current
    if (!isBackupDue(now, this.#lastBackupAt(), this.#lastAttemptAt)) return Promise.resolve()
    this.#lastAttemptAt = now
    this.#current = this.#run()
      .then(
        () => {
          this.#hasFailed = false
        },
        () => {
          this.#hasFailed = true
        },
      )
      .finally(() => {
        this.#current = undefined
      })
    return this.#current
  }

  start(): void {
    void this.check()
    this.#timer = setInterval(() => void this.check(), CHECK_DELAY)
    this.#timer.unref()
  }

  stop(): void {
    clearInterval(this.#timer)
  }
}

/** Un processus à part : copier et chiffrer ne ralentit pas les pages. */
function runInProcess(): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [join(import.meta.dirname, 'run-backup.ts')], (error, stdout, stderr) => {
      if (stdout) console.log(stdout.trim())
      if (stderr) console.error(stderr.trim())
      if (error) reject(error)
      else resolve()
    })
  })
}
