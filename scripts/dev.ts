// Lance le serveur et Vite ensemble, avec rechargement à chaque modification.
import { spawn } from 'node:child_process'

const children = [
  spawn(process.execPath, ['--watch', '--env-file-if-exists=.env', 'server/main.ts'], {
    stdio: 'inherit',
  }),
  spawn(process.execPath, ['--env-file-if-exists=.env', 'node_modules/vite/bin/vite.js'], {
    stdio: 'inherit',
  }),
]

const stop = () => {
  for (const child of children) child.kill()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
for (const child of children) child.once('exit', stop)
