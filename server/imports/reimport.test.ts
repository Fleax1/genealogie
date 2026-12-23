import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { family, fictionalArchive, file, person } from '../../tests/support/family.ts'
import { dumpTree, hashFiles, startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
beforeEach(async () => {
  server = await startTestServer()
})
afterEach(() => server.close())

describe('réimport', () => {
  let id: number
  let rootId: number
  beforeEach(async () => {
    id = await server.createTree()
    await server.importFile(id, file(...family))
    rootId = (await server.people(id, 'jean'))[0]!.id
    await server.call('PATCH', `/trees/${id}`, { rootId })
  })
  const identifiers = () =>
    server.db.$client.prepare('SELECT id, kind, xref FROM records WHERE tree_id = ? ORDER BY id').all(id)

  it('attend une confirmation et ne change rien avant', async () => {
    const before = dumpTree(server.db, id)
    const job = await server.importFile(id, file(...family, ...person('I4', 'Rose /Témoin/', '1806')))
    expect(job).toMatchObject({
      state: 'confirm',
      preview: { before: { individuals: 3 }, after: { individuals: 4 }, counts: { kept: 3, added: 1, removed: 0 }, questions: [], isSameFile: false },
    })
    expect(dumpTree(server.db, id)).toEqual(before)
    await server.call('DELETE', `/trees/${id}/import`)
    expect(dumpTree(server.db, id)).toEqual(before)
  })

  it('du même fichier deux fois, ne crée aucun doublon et garde les identifiants internes', async () => {
    const before = identifiers()
    for (let turn = 0; turn < 2; turn++) {
      expect(await server.importFile(id, file(...family))).toMatchObject({ state: 'confirm', preview: { isSameFile: true } })
      expect(await server.confirm(id)).toBeNull()
      expect(identifiers()).toEqual(before)
      expect((await server.tree(id)).root?.id).toBe(rootId)
    }
    expect((await server.report(id)).reimport).toEqual({ kept: 3, added: 0, removed: 0 })
  })

  it('copie la base avant de remplacer', async () => {
    await server.importFile(id, file(...family))
    expect(existsSync(join(server.dataDir, 'backups'))).toBe(false)
    await server.confirm(id)
    expect(readdirSync(join(server.dataDir, 'backups'))).toEqual([expect.stringMatching(/avant-reimport\.sqlite$/)])
  })

  it('garde le fichier d’origine des trois derniers imports, et les images des deux derniers', async () => {
    for (let turn = 0; turn < 4; turn++) {
      await server.importFile(id, fictionalArchive(20, 1).archive)
      await server.confirm(id, { [rootId]: null })
    }
    const files = Object.keys(hashFiles(join(server.dataDir, 'trees', String(id))))
    expect(files.filter((path) => path.endsWith('/source'))).toHaveLength(3)
    expect(new Set(files.filter((path) => path.includes('/media/')).map((path) => path.split('/')[1])).size).toBe(2)
  })

  it('un nom ou une date corrigé ne détache pas la racine', async () => {
    const corrected = family.map((line) => (line === '1 NAME Jean /Témoin/' ? '1 NAME Jehan /Témoin/' : line))
    expect(await server.importFile(id, file(...corrected))).toMatchObject({ preview: { questions: [] } })
    await server.confirm(id)
    expect((await server.tree(id)).root).toEqual({ id: rootId, name: 'Jehan Témoin', life: '° 1802' })
  })

  it('un identifiant changé se retrouve par nom, dates et famille', async () => {
    const renumbered = family.map((line) => line.replace('@I3@', '@P77@'))
    expect(await server.importFile(id, file(...renumbered))).toMatchObject({ preview: { questions: [] } })
    await server.confirm(id)
    expect((await server.tree(id)).root?.id).toBe(rootId)
    expect(server.db.$client.prepare('SELECT xref FROM records WHERE id = ?').get(rootId)).toEqual({ xref: '@P77@' })
  })

  describe('un cas douteux', () => {
    const doubtful = file(...person('P1', 'Jean /Témoin/', '1802'), ...person('P2', 'Jean /Témoin/', 'ABT 1803'))

    it('pose la question, et la repose tant qu’il n’y a pas de réponse', async () => {
      const job = await server.importFile(id, doubtful)
      expect(job).toMatchObject({
        state: 'confirm',
        preview: { questions: [{ person: { id: rootId }, candidates: [{ life: '° 1802', sameXref: false }, { life: '° vers 1803' }] }] },
      })
      const before = dumpTree(server.db, id)
      expect(await server.confirm(id)).toMatchObject({ state: 'confirm' })
      expect(await server.confirm(id, { [rootId]: 'inventée' })).toMatchObject({ state: 'confirm' })
      expect(dumpTree(server.db, id)).toEqual(before)
    })

    it('suit la réponse', async () => {
      const job = await server.importFile(id, doubtful)
      const key = job?.state === 'confirm' ? job.preview.questions[0]!.candidates[1]!.key : ''
      expect(await server.confirm(id, { [rootId]: key })).toBeNull()
      expect((await server.tree(id)).root).toEqual({ id: rootId, name: 'Jean Témoin', life: '° vers 1803' })
    })

    it('accepte « aucune » : l’arbre n’a plus de racine', async () => {
      await server.importFile(id, doubtful)
      expect(await server.confirm(id, { [rootId]: null })).toBeNull()
      expect((await server.tree(id)).root).toBeNull()
    })
  })

  describe('marquages « sans objet »', () => {
    let anneId: number
    const marks = async () => (await server.compact(id)).marks
    beforeEach(async () => {
      anneId = (await server.people(id, 'anne'))[0]!.id
      for (const field of ['death', 'job']) await server.mark(id, anneId, field)
      await server.mark(id, rootId, 'job')
    })

    it('survivent à deux réimports du même fichier, avec leur auteur et leur date', async () => {
      const read = () => server.db.$client.prepare('SELECT * FROM exemptions ORDER BY individual_id, field').all()
      const before = read()
      expect(before).toHaveLength(3)
      for (let turn = 0; turn < 2; turn++) {
        expect(await server.importFile(id, file(...family))).toMatchObject({ preview: { questions: [] } })
        await server.confirm(id)
        expect(read()).toEqual(before)
      }
    })

    it('suivent une personne dont l’identifiant change', async () => {
      await server.importFile(id, file(...family.map((line) => line.replace('@I2@', '@P77@'))))
      await server.confirm(id)
      expect(await marks()).toEqual({ [anneId]: ['death', 'job'], [rootId]: ['job'] })
    })

    it('un cas douteux pose la question, sans la confondre avec la racine', async () => {
      const doubtful = file(...person('I3', 'Jean /Témoin/', '12 MAR 1802'), ...person('P1', 'Anne /Fictif/', '1775'), ...person('P2', 'Anne /Fictif/', 'ABT 1775'))
      const job = await server.importFile(id, doubtful)
      const questions = job?.state === 'confirm' ? job.preview.questions : []
      expect(questions).toMatchObject([{ person: { id: anneId }, isRoot: false, isMarked: true, candidates: [{}, {}] }])
      expect(await server.confirm(id, { [anneId]: questions[0]!.candidates[1]!.key })).toBeNull()
      expect(await marks()).toEqual({ [anneId]: ['death', 'job'], [rootId]: ['job'] })
    })

    it('une personne disparue est annoncée avant que ses marquages ne partent', async () => {
      const job = await server.importFile(id, file(...person('I3', 'Jean /Témoin/', '12 MAR 1802')))
      expect(job).toMatchObject({ preview: { questions: [{ person: { id: anneId }, isRoot: false, candidates: [] }] } })
      await server.confirm(id)
      expect(await marks()).toEqual({ [rootId]: ['job'] })
    })
  })

  it('prévient quand la racine a disparu du fichier', async () => {
    expect(await server.importFile(id, file(...person('X1', 'Zoé /Gabarit/', '1900')))).toMatchObject({
      preview: { questions: [{ person: { id: rootId, name: 'Jean Témoin' }, candidates: [] }] },
    })
    expect(await server.confirm(id)).toBeNull()
    expect((await server.tree(id)).root).toBeNull()
  })
})
