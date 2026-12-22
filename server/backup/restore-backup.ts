// Restaure une sauvegarde dans un dossier vide. La clé privée est demandée, jamais passée dans la commande.
import { resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { restoreBackup, RestoreError } from './restore.ts'

const [archive, folder] = process.argv.slice(2)
if (!archive || !folder) {
  console.error('Usage : npm run backup:restore -- chemin/de/la/sauvegarde.tar.gz.age dossier-vide')
  process.exit(1)
}

async function askPrivateKey(): Promise<string> {
  process.stderr.write('Clé privée (elle ne s’affiche pas) : ')
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() })
  const prompt = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY === true })
  const answer = await prompt.question('')
  prompt.close()
  process.stderr.write('\n')
  return answer.trim()
}

try {
  const manifest = await restoreBackup(resolve(archive), resolve(folder), await askPrivateKey())
  console.log(`Sauvegarde du ${new Date(manifest.createdAt).toLocaleString('fr-FR')} restaurée et vérifiée dans ${resolve(folder)}.`)
  for (const { id, individuals, families, files } of manifest.trees) {
    console.log(`  Arbre ${id} : ${individuals} individus, ${families} familles, ${files} images ou fichiers`)
  }
} catch (error) {
  console.error(error instanceof RestoreError ? error.message : `Restauration impossible : ${(error as Error).message}`)
  process.exitCode = 1
}
