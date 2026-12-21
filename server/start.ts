import { openDatabase, type AppDatabase, type ConnectOptions } from './db/database.ts'
import { createApi } from './api.ts'
import { tidyAllFiles } from './files.ts'
import { ImportJobs } from './imports/jobs.ts'
import { readAllImportFolders } from './trees/queries.ts'
import { ensureLocalOwner } from './trees/writer.ts'

/** Ouvre la base, efface les restes d'un arrêt brutal et prépare l'API. */
export async function startServices(dataDir: string, options: ConnectOptions = {}) {
  const db: AppDatabase = openDatabase(dataDir, options)
  const owner = ensureLocalOwner(db)
  await tidyAllFiles(dataDir, readAllImportFolders(db))
  const jobs = new ImportJobs(db, dataDir)
  return { db, jobs, api: createApi({ db, dataDir, jobs, userOf: () => owner }) }
}
