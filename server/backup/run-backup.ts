// Fait une sauvegarde maintenant. Lancé chaque nuit par l'application, dans un processus à part.
import { readConfig } from '../config.ts'
import { createBackup } from './create.ts'

try {
  const { dataDir, backup } = readConfig(process.env)
  if (!backup) throw new Error('Les sauvegardes ne sont pas configurées : BACKUP_PUBLIC_KEY et BACKUP_DIR.')
  const { size, manifest } = await createBackup(dataDir, backup)
  console.log(`Sauvegarde faite : ${manifest.trees.length} arbre(s), ${(size / 1024 ** 2).toFixed(1)} Mo.`)
} catch (error) {
  console.error(`Sauvegarde impossible : ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`)
  process.exitCode = 1
}
