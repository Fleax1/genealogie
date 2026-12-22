import { rmSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { temporaryFolder } from '../tests/support/server.ts'
import { AlreadyRunning, lockDataFolder } from './lock.ts'

let folder: string
beforeEach(() => {
  folder = temporaryFolder()
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

it('refuse une deuxième instance sur les mêmes données', async () => {
  const release = await lockDataFolder(folder)
  await expect(lockDataFolder(folder, 0)).rejects.toThrow(AlreadyRunning)
  release()
})

it('laisse la place à la suivante dès l’arrêt de la première', async () => {
  const release = await lockDataFolder(folder)
  const next = lockDataFolder(folder, 5000)
  await wait(50)
  release()
  ;(await next)()
})
