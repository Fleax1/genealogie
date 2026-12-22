import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { family, fictionalArchive, file } from '../../tests/support/family.ts'
import { snapshot, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { buildZip } from '../../tests/support/zip.ts'

let server: TestServer
beforeEach(async () => {
  server = await startTestServer()
})
afterEach(() => server.close())

describe('import refusé ou interrompu', () => {
  const damaged = file(...family, '0 @O1@ OBJE', '1 FILE a.jpg')
  it.each([
    ['un fichier quelconque', 'bonjour', /HEAD/],
    ['un ANSEL', '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR ANSEL\n0 TRLR\n', /ANSEL/],
    ['un ZIP piégé', buildZip([{ name: '../../evasion.txt', content: 'x' }, { name: 'gedcom.ged', content: damaged }]), /en dehors/],
    ['une image à la taille mensongère', buildZip([{ name: 'gedcom.ged', content: damaged }, { name: 'a.jpg', content: 'image', announcedSize: 2 }]), /taille/],
    ['une image abîmée', buildZip([{ name: 'gedcom.ged', content: damaged }, { name: 'a.jpg', content: 'image', announcedCrc: 1 }]), /abîmé/],
  ])('%s ne laisse aucune trace, dans un arbre vide comme dans un arbre rempli', async (_, content, message) => {
    const [empty, filled] = [await server.createTree(), await server.createTree()]
    await server.importFile(filled, file(...family))
    for (const id of [empty, filled]) {
      const before = snapshot(server, id)
      let job = await server.importFile(id, content)
      if (job?.state === 'confirm') job = await server.confirm(id)
      expect(job).toMatchObject({ state: 'failed', message: expect.stringMatching(message) })
      expect(snapshot(server, id)).toEqual(before)
      expect(readdirSync(join(server.dataDir, 'staging'))).toEqual([])
      await server.call('DELETE', `/trees/${id}/import`)
      expect((await server.tree(id)).job).toBeNull()
    }
    expect(existsSync(join(server.dataDir, '..', 'evasion.txt'))).toBe(false)
  })

  it('une annulation en cours de route laisse l’arbre comme avant', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const before = snapshot(server, id)
    await server.importFile(id, fictionalArchive(8000, 1).archive)
    await server.call('POST', `/trees/${id}/import/confirm`, {})
    for (;;) {
      const { job } = await server.tree(id)
      if (job?.state === 'running' && job.step === 'saving' && job.done) break
      if (!job) throw new Error('L’import s’est terminé avant l’annulation.')
      await wait(2)
    }
    await server.call('DELETE', `/trees/${id}/import`)
    expect(snapshot(server, id)).toEqual(before)
    expect(readdirSync(join(server.dataDir, 'staging'))).toEqual([])
  })

  it('un arrêt brutal pendant l’enregistrement ne laisse rien au redémarrage', async () => {
    const id = await server.createTree()
    await server.importFile(id, file(...family))
    const before = snapshot(server, id)
    const folder = 'interrompu'
    mkdirSync(join(server.dataDir, 'staging', folder), { recursive: true })
    writeFileSync(join(server.dataDir, 'staging', folder, 'source'), fictionalArchive(8000, 1).archive)
    const script = `
      import { connect } from './server/db/database.ts'
      import { runImport } from './server/imports/run-import.ts'
      const request = ${JSON.stringify({ dataDir: server.dataDir, treeId: id, userId: 'local', folder, fileName: 'a', fileHash: 'a', fileSize: 1, isConfirmed: true, answers: {} })}
      await runImport(connect(request.dataDir), request, (step, done) => {
        if (step === 'saving' && done >= 2000) process.kill(process.pid, 'SIGKILL')
      })`
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { cwd: join(import.meta.dirname, '../..') })
    const end = await new Promise((resolve) => child.once('exit', (code, signal) => resolve([code, signal])))
    // Windows arrête aussi le processus net, mais n'a pas de signaux : il rend le code 1.
    expect(end).toEqual(process.platform === 'win32' ? [1, null] : [null, 'SIGKILL'])
    expect(readdirSync(join(server.dataDir, 'trees', String(id)))).toContain(folder)

    server.db.$client.close()
    server = await startTestServer({ dataDir: server.dataDir })
    expect(snapshot(server, id)).toEqual(before)
  })
})
