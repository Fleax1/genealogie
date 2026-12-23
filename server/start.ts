import { createAuth } from './auth/auth.ts'
import { BackupService } from './backup/service.ts'
import type { Access, BackupConfig } from './config.ts'
import { openDatabase, type AppDatabase, type ConnectOptions } from './db/database.ts'
import type { Download } from './claude/download.ts'
import { createApi } from './api.ts'
import { ExportJobs } from './exports/jobs.ts'
import { tidyAllFiles } from './files.ts'
import { ImportJobs } from './imports/jobs.ts'
import { Printer } from './pdf/printer.ts'
import { readTreeFiles } from './trees/photos.ts'
import { ensureOwners, forgetExpired } from './trees/writer/accounts.ts'

export interface ServiceOptions extends ConnectOptions {
  access?: Access
  backup?: BackupConfig | undefined
  download?: Download
}

/** Ouvre la base, efface les restes d'un arrêt brutal et prépare l'API. */
export async function startServices(dataDir: string, { access = { mode: 'local' }, backup, download, ...options }: ServiceOptions = {}) {
  const db: AppDatabase = openDatabase(dataDir, options)
  const isOnline = access.mode === 'google'
  const owner = ensureOwners(db, isOnline ? access.ownerEmails : undefined)
  forgetExpired(db)
  await tidyAllFiles(dataDir, (treeId) => readTreeFiles(db, treeId))
  const jobs = new ImportJobs(db, dataDir)
  const exports = new ExportJobs(dataDir)
  const backups = backup && new BackupService(backup)
  const login = isOnline ? { mode: 'google' as const, auth: createAuth(db, access), publicUrl: access.publicUrl } : { mode: 'local' as const, owner }
  return { db, jobs, backups, api: createApi({ db, dataDir, jobs, exports, printer: new Printer(dataDir), login, backups, download }) }
}
