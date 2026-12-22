import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blankAct } from '../../core/acts.ts'
import { actEntry, cited, someone } from '../../tests/support/acts.ts'
import { file, person, tinyJpeg, tinyPng, witnesses } from '../../tests/support/family.ts'
import { dumpTree, snapshot, startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
let id: number
let jean: number
const content = file(...witnesses, '0 @S1@ SOUR', '1 TITL Registre importé', '1 REPO @R1@', '2 CALN 3 E 1', '0 @R1@ REPO', '1 NAME Archives de Testigny')
const personId = async (name: string) => (await server.people(id, name))[0]!.id
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, content)
  jean = await personId('jean')
})
afterEach(() => server.close())

const folder = () => join(server.dataDir, 'trees', String(id), 'photos')
const filesIn = () => (existsSync(folder()) ? readdirSync(folder()).sort() : [])
const contentOf = () => Object.fromEntries(Object.entries(dumpTree(server.db, id)).filter(([name]) => !['changes', 'change_records', 'trees'].includes(name)))
const status = async (path: string) => (await server.app.request(path)).status
const eventOf = async (tag: string, one = jean) => (await server.details(id, one)).events.find((event) => event.tag === tag)
const deposit = (label = 'acte') => server.saveAct(id, { kind: 'deposit', title: label }, [tinyJpeg(label)])
const fields = { ...blankAct(), repository: 'archives de testigny', callNumber: '3 E 12', view: '43', link: 'https://exemple.fr/43', transcription: 'L’an dix' }

describe('saisir un acte', () => {
  it('écrit l’acte, les personnes citées et l’image en un seul changement, qui s’annule', async () => {
    const before = contentOf()
    const answer = await server.saveAct(id, actEntry(jean, { tag: 'DEAT', date: '3 février 1850', place: 'Testigny' }, {
      fields, cited: [cited({ id: await personId('pierre') }, 'father', { life: 'dead' }), cited(someone('Luc'), 'declarant', { job: 'maçon' })],
    }), [tinyJpeg('page 1'), tinyJpeg('page 2')])
    expect(answer).toMatchObject({ status: 200, body: { changeId: expect.any(Number), actId: expect.any(Number) } })

    const death = (await eventOf('DEAT'))!
    expect(death).toMatchObject({ date: '3 FEB 1850', place: 'Testigny', quality: '3' })
    expect(death.citations[0]).toMatchObject({ title: 'Décès de Jean Témoin, 3 février 1850', repository: 'Archives de Testigny, 3 E 12', view: '43', actId: answer.body.actId })
    expect(death.associates).toEqual([{ role: 'Père', personId: expect.any(Number), life: 'dead' }, { role: 'Déclarant', personId: await personId('luc'), life: 'alive' }])
    expect(filesIn()).toHaveLength(2)

    const act = await server.act(id, answer.body.actId!)
    expect(act).toMatchObject({ fields: { ...fields, title: 'Décès de Jean Témoin, 3 février 1850', repository: 'Archives de Testigny' }, media: [{ state: 'stored', title: 'Décès de Jean Témoin, 3 février 1850' }, {}] })
    expect(act.facts).toEqual([
      { recordId: jean, personIds: [jean], label: 'Décès', date: '3 FEB 1850', place: 'Testigny', quality: '3' },
      expect.objectContaining({ label: 'Profession : maçon' }),
    ])
    expect(await status(`/api/trees/${id}/media/${act.media[0]!.recordId}/0`)).toBe(200)
    expect((await server.acts(id)).acts).toEqual([
      expect.objectContaining({ title: 'Registre importé', citedBy: 0, hasText: false }), expect.objectContaining({ id: answer.body.actId, citedBy: 2, hasText: true, callNumber: '3 E 12' }),
    ])
    expect((await server.acts(id)).repositories).toEqual(['Archives de Testigny'])

    const { changes: [change] } = await server.history(id)
    expect(change!.records).toEqual(expect.arrayContaining([
      expect.objectContaining({ act: 'Décès de Jean Témoin, 3 février 1850', fate: 'added', lines: expect.arrayContaining([{ label: 'Dépôt', after: 'Archives de Testigny' }, { label: 'Images', after: '2 images' }]) }),
      expect.objectContaining({ personIds: [jean], lines: [{ label: 'Décès', after: '3 février 1850, Testigny' }] }),
    ]))
    const after = contentOf()
    const undone = await server.undo(id, answer.body.changeId!)
    expect(contentOf()).toEqual(before)
    await server.undo(id, undone.body.changeId)
    expect(contentOf()).toEqual(after)
  })

  it('sert à la période probable : un père dit décédé l’était avant l’acte', async () => {
    const pierre = await personId('pierre')
    await server.saveAct(id, actEntry(jean, { tag: 'DEAT', date: '1850' }, { cited: [cited({ id: pierre }, 'father', { life: 'dead' }), cited({ id: await personId('rose') }, 'witness')] }))
    const { people } = await server.compact(id)
    expect(people.find((one) => one.id === pierre)!.deathSigns).toEqual([{ tag: 'DEAT', date: '1850', role: 'FATH', of: jean }])
    expect(people.find(({ given }) => given === 'Rose')).not.toHaveProperty('deathSigns')
  })

  it('refuse une saisie fausse ou dépassée, sans laisser d’image', async () => {
    const before = snapshot(server, id)
    const { version } = await server.tree(id)
    const send = (edit: Parameters<TestServer['saveAct']>[1], images = [tinyJpeg()], one?: string) => server.saveAct(id, edit, images, one)
    expect(await send(actEntry(jean, {}, { fields: { ...blankAct(), link: 'javascript:alert(1)' } }))).toMatchObject({ status: 400, body: { error: expect.stringContaining('lien') } })
    expect((await send(actEntry(999_999, {}))).status).toBe(400)
    expect((await send(actEntry(jean, {}, { actId: jean }))).status).toBe(400)
    expect((await send({ kind: 'autre' } as never)).status).toBe(400)
    expect((await send({ kind: 'deposit', title: '' }, [])).status).toBe(400)
    // La première image est bonne, la seconde non : aucune ne reste.
    expect((await send({ kind: 'deposit', title: '' }, [tinyJpeg(), tinyPng])).status).toBe(400)
    expect((await send({ kind: 'deposit', title: '' }, Array.from({ length: 7 }, () => tinyJpeg()))).status).toBe(400)
    expect((await send(actEntry(jean, {}), [tinyJpeg()], `${version}x`)).status).toBe(409)
    expect({ ...snapshot(server, id), files: undefined }).toEqual({ ...before, files: undefined })
    expect(filesIn()).toEqual([])
    expect((await server.call('GET', `/trees/${id}/acts/${jean}`)).status).toBe(404)
  })
})

describe('images déposées', () => {
  it('se déposent à la suite sans relire l’arbre, puis se rattachent', async () => {
    const { version } = await server.tree(id)
    for (const label of ['IMG 1', 'IMG 2']) expect((await server.saveAct(id, { kind: 'deposit', title: label }, [tinyJpeg(label)], version)).status).toBe(200)
    const waiting = (await server.acts(id)).acts.filter(({ citedBy, image }) => citedBy === 0 && image)
    expect(waiting.map(({ title }) => title)).toEqual(['IMG 1', 'IMG 2'])
    await server.saveAct(id, actEntry(jean, { tag: 'CHR', date: '13 mars 1802' }, { actId: waiting[0]!.id, fields: { ...blankAct(), title: 'Baptême' } }))
    expect((await server.acts(id)).acts.find(({ id: one }) => one === waiting[0]!.id)).toMatchObject({ title: 'Baptême', citedBy: 1, image: {} })
  })
})

describe('citer un acte existant', () => {
  const cite = async (actId: number, at: number | null, quality = '2') => {
    const { xref } = (await server.acts(id)).acts.find((one) => one.id === actId)!
    return server.edit(id, jean, { kind: 'citations', at, citations: [{ at: null, source: xref, page: 'vue 4', quality }] })
  }
  it('se fait depuis une fiche, et compte comme une preuve', async () => {
    const { body } = await deposit()
    const { at } = (await eventOf('BIRT'))!
    expect((await cite(body.actId!, at!)).status).toBe(200)
    expect(await eventOf('BIRT')).toMatchObject({ quality: '2', citations: [{ page: 'vue 4' }] })
    expect((await server.history(id, jean)).changes[0]!.records[0]!.lines).toEqual([{ label: 'Naissance, source', after: 'acte, vue 4, déduction' }])
    expect((await server.edit(id, jean, { kind: 'citations', at: null, citations: [{ at: null, source: '@I1@', page: '', quality: '' }] })).status).toBe(400)
  })

  it('empêche d’annuler l’ajout de l’acte, mais pas de le supprimer', async () => {
    const { body } = await deposit()
    await cite(body.actId!, null)
    expect(await server.undo(id, body.changeId!)).toMatchObject({ status: 400, body: { error: expect.stringContaining('cité') } })
    const { images, ...before } = { images: filesIn(), content: contentOf() }
    const removed = await server.saveAct(id, { kind: 'delete', actId: body.actId! })
    expect(removed.status).toBe(200)
    expect((await server.details(id, jean)).about.citations).toEqual([])
    expect((await server.undo(id, removed.body.changeId!)).status).toBe(200)
    expect(contentOf()).toEqual(before.content)
    expect(filesIn()).toEqual(images)
  })

  it('n’annule pas vers une version qui cite un acte supprimé depuis', async () => {
    const { body } = await deposit()
    await cite(body.actId!, null)
    const dropped = await server.edit(id, jean, { kind: 'citations', at: null, citations: [] })
    const deleted = await server.saveAct(id, { kind: 'delete', actId: body.actId! })
    expect(await server.undo(id, dropped.body.changeId)).toMatchObject({ status: 400, body: { error: expect.stringContaining('supprimé') } })
    await server.undo(id, deleted.body.changeId!)
    expect((await server.undo(id, dropped.body.changeId)).status).toBe(200)
  })

  it('laisse en place un dépôt qui sert à un autre acte', async () => {
    const mairie = { ...blankAct(), repository: 'Mairie' }
    const first = await server.saveAct(id, actEntry(jean, { tag: 'CHR', date: '1802' }, { fields: mairie }))
    const second = await server.saveAct(id, actEntry(await personId('rose'), { tag: 'DEAT', date: '1850' }, { fields: mairie }))
    expect((await server.undo(id, first.body.changeId!)).status).toBe(200)
    expect((await server.act(id, second.body.actId!)).fields.repository).toBe('Mairie')
  })
})

describe('réimport', () => {
  const reimport = async (text: string) => {
    const job = await server.importFile(id, text)
    expect(await server.confirm(id)).toBeNull()
    return job
  }
  it('garde les actes saisis, avec leur dépôt et leurs images, à rattacher de nouveau', async () => {
    await deposit('IMG 1')
    const { body } = await server.saveAct(id, actEntry(jean, { tag: 'DEAT', date: '1850' }, { fields }), [tinyJpeg('décès')])
    await server.saveAct(id, actEntry(jean, { tag: 'CHR', date: '1802' }, { fields: { ...blankAct(), repository: 'Mairie' } }))
    // Le nouveau fichier utilise le même identifiant que l'acte, pour autre chose.
    const { xref } = await server.act(id, body.actId!)
    const next = file(...person('I3', 'Jean /Témoin/', '12 MAR 1802'), `0 ${xref} SOUR`, '1 TITL Autre registre', '0 @R7@ REPO', '1 NAME Archives de Testigny')
    for (let turn = 0; turn < 2; turn++) {
      const job = await reimport(next)
      // Jean est modifié la première fois. Les actes ajoutés, eux, sont gardés : ils ne comptent pas.
      expect(job).toMatchObject({ preview: { edited: turn === 0 ? 1 : 0, after: { sources: 4 } } })
      const { acts, repositories } = await server.acts(id)
      expect(acts.map(({ title, citedBy }) => [title, citedBy])).toEqual([['Autre registre', 0], ['IMG 1', 0], ['Décès de Jean Témoin, 1850', 0], ['Baptême de Jean Témoin, 1802', 0]])
      expect(repositories).toEqual(['Archives de Testigny', 'Mairie'])
      const kept = await server.act(id, body.actId!)
      expect(kept).toMatchObject({ fields: { repository: 'Archives de Testigny', transcription: 'L’an dix' }, media: [{ state: 'stored' }] })
      expect(await status(`/api/trees/${id}/media/${kept.media[0]!.recordId}/0`)).toBe(200)
    }
    expect((await server.saveAct(id, actEntry(jean, { tag: 'DEAT', date: '1850' }, { actId: body.actId!, fields }))).status).toBe(200)
    expect((await eventOf('DEAT'))!.citations).toHaveLength(1)
  })
})
