import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { actEntry } from '../../tests/support/acts.ts'
import { family, file, person, tinyJpeg, tinyPng } from '../../tests/support/family.ts'
import { contentOf } from '../../tests/support/same-tree.ts'
import { dumpTree, hashFiles, snapshot, startTestServer, type TestServer } from '../../tests/support/server.ts'
import { buildZip } from '../../tests/support/zip.ts'

let server: TestServer
let id: number
let ids: Record<'pierre' | 'anne' | 'jean', number>
const image = ['1 OBJE @O1@', '0 @O1@ OBJE', '1 FILE jean.png', '2 FORM image/png']
const lines = [...family.slice(0, -4), ...image, ...family.slice(-4)]
const pack = (content: string[]) => buildZip([{ name: 'gedcom.ged', content: file(...content) }, { name: 'jean.png', content: tinyPng }])
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, pack(lines), 'arbre.gdz')
  const find = async (name: string) => (await server.people(id, name))[0]!.id
  ids = { pierre: await find('pierre'), anne: await find('anne'), jean: await find('jean') }
})
afterEach(() => server.close())

const died = (date: string) => ({ kind: 'event' as const, at: null, event: { tag: 'DEAT', type: '', value: '', date, place: '', cause: '', notes: [] } })
const newcomer = (given: string) => ({ person: { given, surname: 'Témoin', sex: '' as const, birth: { date: '', place: '' }, isDead: false, death: { date: '', place: '' } } })
const deathOf = async (personId: number) => (await server.details(id, personId)).events.find(({ tag }) => tag === 'DEAT')?.date
/** Le même contenu, avec le décès de Jean. */
const withDeath = (date: string) => lines.flatMap((line) => (line === '2 DATE 12 MAR 1802' ? [line, '1 DEAT', `2 DATE ${date}`] : [line]))
/** Une saisie de chaque sorte : fiche modifiée, enfant ajouté, acte, photo et portrait. */
async function fill() {
  await server.edit(id, ids.pierre, died('1830'))
  await server.relate(id, { kind: 'child', of: ids.pierre, familyId: null, pedigree: 'birth', who: newcomer('Rose') })
  const act = await server.saveAct(id, actEntry(ids.anne, { tag: 'DEAT', date: '1840' }), [tinyJpeg('acte')])
  expect(act.status).toBe(200)
  await server.addPhoto(id, ids.jean, 'Au moulin', tinyJpeg('jean'))
  const photo = (await server.details(id, ids.jean)).about.media.find(({ caption }) => caption === 'Au moulin')!
  expect((await server.choosePortrait(id, ids.jean, photo.recordId, tinyJpeg('visage'))).status).toBe(200)
}

describe('réimport comparé', () => {
  it('garde tout ce qui a été saisi, et prend ce que le fichier ajoute', async () => {
    await fill()
    const before = contentOf(server, id)
    expect(await server.importFile(id, pack(lines))).toMatchObject({ preview: { points: { conflict: 0, changed: 0, added: 0, removed: 0 }, questions: [] } })
    expect(await server.confirm(id)).toBeNull()
    expect(contentOf(server, id)).toEqual(before)

    const next = [...withDeath('1850'), '1 CHIL @I9@', ...person('I9', 'Luc /Témoin/', '1809')]
    expect(await server.importFile(id, pack(next))).toMatchObject({ preview: { points: { conflict: 0, changed: 1, added: 1, removed: 0 }, after: { individuals: 5 } } })
    expect(await server.confirm(id)).toBeNull()
    expect([await deathOf(ids.pierre), await deathOf(ids.jean)]).toEqual(['1830', '1850'])
    expect((await server.people(id)).map(({ name }) => name).sort()).toEqual(['Anne Fictif', 'Jean Témoin', 'Luc Témoin', 'Pierre Témoin', 'Rose Témoin'])
    expect((await server.acts(id)).acts).toMatchObject([{ citedBy: 1 }])
    // Rose reste une saisie de l'appli, pas une fiche du fichier.
    expect(server.db.$client.prepare(`SELECT count(*) FROM records WHERE tree_id = ? AND kind = 'INDI' AND origin = 'manual'`).pluck().get(id)).toBe(1)
  })

  it('montre un conflit sans rien écrire, puis suit le choix', async () => {
    await server.edit(id, ids.jean, died('1849'))
    const before = snapshot(server, id)
    expect(await server.importFile(id, pack(withDeath('1850')))).toMatchObject({ preview: { points: { conflict: 1 } } })
    const { items, total } = await server.points(id, 'conflict')
    expect(total).toBe(1)
    expect(items).toMatchObject([{ recordId: ids.jean, title: 'Jean Témoin', choice: 'mine', lines: [{ before: '1849', after: '1850' }] }])
    expect(snapshot(server, id)).toEqual(before)
    expect(await server.confirm(id, {}, { [items[0]!.key]: 'file' })).toBeNull()
    expect(await deathOf(ids.jean)).toBe('1850')
  })

  it('un refus tient, et n’est pas proposé de nouveau', async () => {
    const next = [...lines, '1 CHIL @I9@', ...person('I9', 'Luc /Témoin/', '1809')]
    await server.importFile(id, pack(next))
    await server.confirm(id, {}, { added: 'mine' })
    expect(await server.people(id, 'luc')).toEqual([])
    expect(await server.importFile(id, pack(next))).toMatchObject({ preview: { points: { added: 0, conflict: 0, changed: 0 } } })
    await server.confirm(id)
    expect(await server.people(id, 'luc')).toEqual([])
  })

  it('refait la comparaison avec une réponse, avant de confirmer', async () => {
    await server.relate(id, { kind: 'child', of: ids.pierre, familyId: null, pedigree: 'birth', who: { person: { ...newcomer('Rose').person, birth: { date: '1805', place: '' } } } })
    const rose = (await server.people(id, 'rose'))[0]!.id
    const next = [...lines, '1 CHIL @I9@', '1 CHIL @I8@', ...person('I9', 'Rose /Témoin/', '1805'), ...person('I8', 'Rose /Témoin/', '1805')]
    const job = await server.importFile(id, pack(next))
    const question = job?.state === 'confirm' ? job.preview.questions[0]! : undefined
    expect(question).toMatchObject({ person: { id: rose }, isEdited: true })
    expect(question!.answer).toBeUndefined()
    const before = dumpTree(server.db, id)
    await server.call('POST', `/trees/${id}/import/answers`, { answers: { [rose]: question!.candidates[0]!.key } })
    expect(await server.settle(id)).toMatchObject({ state: 'confirm', preview: { questions: [{ answer: question!.candidates[0]!.key }], counts: { added: 1 } } })
    expect(dumpTree(server.db, id)).toEqual(before)
  })

  it('un export de l’appli, remis dans le même arbre, ne double rien', async () => {
    await fill()
    const [before, photos] = [contentOf(server, id), readdirSync(join(server.dataDir, 'trees', String(id), 'photos')).sort()]
    const { content } = await server.exportTree(id)
    for (let turn = 0; turn < 2; turn++) {
      expect(await server.importFile(id, content)).toMatchObject({ preview: { points: { conflict: 0, changed: 0, added: 0, removed: 0 }, questions: [] } })
      expect(await server.confirm(id)).toBeNull()
      expect(contentOf(server, id)).toEqual(before)
      expect(readdirSync(join(server.dataDir, 'trees', String(id), 'photos')).sort()).toEqual(photos)
    }
    // La même chose sans les images.
    const { content: alone } = await server.exportTree(id, 'ged7')
    expect(await server.importFile(id, alone)).toMatchObject({ preview: { points: { conflict: 0, changed: 0, added: 0, removed: 0 } } })
    await server.confirm(id)
    expect(contentOf(server, id)).toEqual(before)
  })

  it('un fichier envoyé sans ses images garde celles qui sont en place', async () => {
    const before = contentOf(server, id)
    await server.importFile(id, file(...lines))
    await server.confirm(id)
    expect(contentOf(server, id)).toEqual(before)
  })

  it('refuse des choix mal formés et une page inconnue', async () => {
    await server.importFile(id, pack(withDeath('1850')))
    expect((await server.call('POST', `/trees/${id}/import/confirm`, { choices: { changed: 'autre' } })).status).toBe(400)
    expect((await server.call('GET', `/trees/${id}/import/changes?kind=autre`)).status).toBe(400)
    await server.call('DELETE', `/trees/${id}/import`)
    expect((await server.call('GET', `/trees/${id}/import/changes?kind=changed`)).status).toBe(409)
  })
})

describe('retour à l’état d’avant', () => {
  const state = () => {
    const { rows, files } = snapshot(server, id)
    const { trees, ...others } = rows as Record<string, unknown[]>
    return { others: { ...others, tree_snapshots: [] }, root: (trees![0] as { root_id: number }).root_id, files }
  }

  it('n’existe pas après un premier import', async () => {
    expect((await server.tree(id)).previous).toBeNull()
    expect((await server.goBack(id)).status).toBe(409)
  })

  it('remet les fiches, les images et l’historique, puis efface ce qui a suivi', async () => {
    await fill()
    await server.call('PATCH', `/trees/${id}`, { rootId: ids.jean })
    await server.mark(id, ids.anne, 'job')
    const before = state()
    await server.importFile(id, file(...person('I2', 'Anne /Fictif/', '1776')))
    await server.confirm(id, {}, { removed: 'file' })
    expect((await server.people(id)).map(({ name }) => name).sort()).toEqual(['Anne Fictif', 'Rose Témoin'])
    await server.edit(id, ids.anne, { kind: 'delete-event' as const, at: 1 })
    expect((await server.tree(id)).previous).toMatchObject({ fileName: 'arbre.gdz', edits: 1 })

    expect(await server.goBack(id)).toEqual({ status: 202, job: null })
    expect(state()).toEqual(before)
    expect((await server.tree(id)).previous).toBeNull()
    // Une modification d'avant l'import s'annule de nouveau.
    const { changes } = await server.history(id)
    expect(changes[0]!.state).toBe('undoable')
    expect((await server.undo(id, changes[0]!.id)).status).toBe(200)
    expect(readdirSync(join(server.dataDir, 'backups')).some((name) => name.endsWith('avant-retour.sqlite'))).toBe(true)
  })

  it('un import suivant compare encore au bon fichier', async () => {
    await server.edit(id, ids.jean, died('1849'))
    await server.importFile(id, pack(withDeath('1850')))
    await server.confirm(id)
    await server.goBack(id)
    expect(await server.importFile(id, pack(lines))).toMatchObject({ preview: { points: { conflict: 0, changed: 0 }, edited: 1 } })
    await server.confirm(id)
    expect(await deathOf(ids.jean)).toBe('1849')
    expect(Object.keys(hashFiles(join(server.dataDir, 'trees', String(id)))).filter((name) => name.includes('/media/'))).toHaveLength(2)
  })
})
