// Mesure les objectifs de rapidité sur l'application en ligne, avec un arbre fictif de 50 000 individus.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'

const prompt = createInterface({ input: process.stdin, output: process.stdout })
const link = URL.parse((await prompt.question('Lien de secours : ')).trim())
prompt.close()
if (!link?.hash) {
  console.error('Ce lien n’est pas complet.')
  process.exit(1)
}
const child = spawn(
  process.execPath,
  ['node_modules/@playwright/test/cli.js', 'test', '--project=ordinateur', '--workers=1', '--trace=off', '-g', '50 000'],
  { stdio: 'inherit', env: { ...process.env, BASE_URL: link.origin, LOGIN_LINK: link.href } },
)
child.once('exit', (code) => {
  console.log('Pense à supprimer les arbres fictifs que ces mesures ont créés dans l’application.')
  process.exitCode = code ?? 1
})
