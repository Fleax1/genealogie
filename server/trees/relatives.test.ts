import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { NewPerson } from '../../core/edit/relatives.ts'
import type { EditAnswer } from '../../core/tree/trees.ts'
import { family, file, person, witnesses } from '../../tests/support/family.ts'
import { dumpTree, startTestServer, type TestServer } from '../../tests/support/server.ts'

let server: TestServer
let id: number
const ids: Record<string, number> = {}
/** Pierre et Anne, leur fils Jean ; Rose, marraine de Jean et témoin du mariage ; puis une seconde famille, celle de Luc. */
const content = file(...witnesses, ...person('I5', 'Luc /Second/'), ...person('I6', 'Zoé /Second/'), '0 @F2@ FAM', '1 HUSB @I5@', '1 CHIL @I6@')
beforeEach(async () => {
  server = await startTestServer()
  id = await server.createTree()
  await server.importFile(id, content)
  for (const name of ['pierre', 'anne', 'jean', 'rose', 'luc', 'zoé']) ids[name] = (await server.people(id, name))[0]!.id
})
afterEach(() => server.close())

const blank = { date: '', place: '' }
const someone = (given: string, change: Partial<NewPerson> = {}): { person: NewPerson } =>
  ({ person: { given, surname: 'Témoin', sex: '', birth: blank, isDead: false, death: blank, ...change } })
/** Contenu de l'arbre, sans l'historique ni la date de dernière modification. */
const contentOf = (tree = id) =>
  Object.fromEntries(Object.entries(dumpTree(server.db, tree)).filter(([name]) => !['changes', 'change_records', 'trees'].includes(name)))
const familyOf = async (name: string) => (await server.compact(id)).families.find(({ children }) => children.includes(ids[name]!))!

describe('ajouter et relier', () => {
  it('un père ajouté apparaît partout, et l’annulation remet la base à l’identique', async () => {
    const before = contentOf()
    const { status, body } = await server.relate(id, {
      kind: 'parent', of: ids.pierre!, familyId: null, pedigree: 'birth', who: someone('Paul', { sex: 'M', birth: { date: 'vers 1740', place: 'Testigny' }, isDead: true }),
    })
    expect(status).toBe(200)
    const { personId, changeId } = body as EditAnswer
    expect((await server.people(id, 'paul')).map((one) => one.id)).toEqual([personId])
    expect(await familyOf('pierre')).toMatchObject({ partners: [personId], children: [ids.pierre], pedigrees: { [ids.pierre!]: 'BIRTH' } })
    expect((await server.tree(id)).import).toMatchObject({ individuals: 7, families: 3 })
    expect((await server.history(id)).changes[0]!.records).toEqual([
      { recordId: personId, personIds: [personId], names: { [personId!]: 'Paul Témoin' }, fate: 'added', lines: [
        { label: 'Nom', after: 'Paul Témoin' }, { label: 'Sexe', after: 'Homme' }, { label: 'Naissance', after: 'vers 1740, Testigny' }, { label: 'Décès', after: 'sans date ni lieu' },
      ] },
      { recordId: expect.any(Number), personIds: [personId], names: { [personId!]: 'Paul Témoin' }, lines: [{ label: 'Conjoint', after: 'Paul Témoin' }, { label: 'Enfant', after: 'Pierre Témoin' }] },
    ])
    const added = contentOf()
    const undone = await server.undo(id, changeId!)
    expect(contentOf()).toEqual(before)
    // La fiche n'est plus dans l'arbre, mais l'historique se lit encore. Rétablir la remet, avec le même numéro.
    expect((await server.history(id)).changes[1]!.records[0]).toMatchObject({ names: { [personId!]: 'Paul Témoin' } })
    expect((await server.undo(id, undone.body.changeId)).status).toBe(200)
    expect(contentOf()).toEqual(added)
  })

  it('un numéro libéré par une annulation ne sert pas à quelqu’un d’autre', async () => {
    const add = async (given: string) => (await server.relate(id, { kind: 'child', of: ids.luc!, familyId: null, pedigree: 'birth', who: someone(given) })).body as EditAnswer
    const first = await add('Paul')
    await server.undo(id, first.changeId!)
    expect((await add('Rémi')).personId).not.toBe(first.personId)
  })

  it('range les liens comme le ferait un import du même contenu', async () => {
    // Un cadet dans la première famille, une mère dans la seconde.
    await server.relate(id, { kind: 'child', of: ids.pierre!, familyId: (await familyOf('jean')).id, pedigree: 'adopted', who: { id: ids.rose! } })
    await server.relate(id, { kind: 'parent', of: ids.zoé!, familyId: (await familyOf('zoé')).id, pedigree: 'birth', who: { id: ids.anne! } })
    const links = (tree: number, offset: number) => (contentOf(tree).family_members as Record<string, number>[])
      .sort((a, b) => a.position! - b.position!)
      .map((row) => ({ ...row, tree_id: 0, family_id: row.family_id! - offset, individual_id: row.individual_id! - offset }))
    const lines = content.split('\n')
    const at = (line: string) => lines.indexOf(line)
    lines.splice(at('0 @F2@ FAM') + 2, 0, '1 WIFE @I2@')
    // Rose, née en 1780, passe devant Jean.
    lines.splice(at('1 CHIL @I3@'), 0, '1 CHIL @I4@')
    lines.splice(at('0 @I4@ INDI') + 1, 0, '1 FAMC @F1@', '2 PEDI ADOPTED')
    const other = await server.createTree()
    await server.importFile(other, lines.join('\n'))
    const shift = (await server.compact(other)).people[0]!.id - ids.pierre!
    expect(links(id, 0)).toEqual(links(other, shift))
  })

  it('refuse ce qui n’est pas possible, sans rien écrire', async () => {
    const before = dumpTree(server.db, id)
    const parent = { kind: 'parent' as const, of: ids.pierre!, familyId: null, pedigree: 'birth' as const }
    expect(await server.relate(id, { ...parent, who: { id: ids.jean! } })).toMatchObject({ status: 400, body: { error: expect.stringContaining('propre ancêtre') } })
    expect((await server.relate(id, { ...parent, who: someone('', { surname: '' }) })).status).toBe(400)
    const { version } = await server.tree(id)
    const send = (body: unknown, tree = id) => server.call('POST', `/trees/${tree}/relatives`, body)
    expect((await send({ version: `${version}9`, edit: { ...parent, who: someone('Paul') } })).status).toBe(409)
    expect((await send({ version, edit: { kind: 'person', who: someone('Paul') } })).status).toBe(400)
    expect((await send({ edit: { ...parent, who: someone('Paul') } })).status).toBe(400)

    // Une personne d'un autre arbre n'existe pas ici.
    const other = await server.createTree()
    await server.importFile(other, file(...family))
    const stranger = (await server.compact(other)).people[0]!.id
    expect((await server.relate(id, { ...parent, who: { id: stranger } })).status).toBe(400)
    expect(dumpTree(server.db, id)).toEqual(before)
  })
})

describe('détacher et supprimer', () => {
  it('supprimer une fiche, puis l’annuler, garde sa place, ses informations ignorées et ses citations', async () => {
    await server.mark(id, ids.jean!, 'job')
    const before = contentOf()
    const { body } = await server.relate(id, { kind: 'delete', personId: ids.jean! })
    expect((await server.compact(id)).people.map(({ given }) => given)).toEqual(['Pierre', 'Anne', 'Rose', 'Luc', 'Zoé'])
    expect((await server.details(id, ids.rose!)).associates).toMatchObject([{ name: 'Jean Témoin' }, { name: 'Jean Témoin' }])
    expect((await server.history(id)).changes[0]!.records.find(({ fate }) => fate)).toMatchObject({ fate: 'removed', names: { [ids.jean!]: 'Jean Témoin' }, lines: [] })
    expect((await server.undo(id, body.changeId)).status).toBe(200)
    expect(contentOf()).toEqual(before)
  })

  it('une famille vidée disparaît et revient à sa place', async () => {
    const before = contentOf()
    const { body } = await server.relate(id, { kind: 'unlink', personId: ids.luc!, familyId: (await familyOf('zoé')).id, role: 'partner' })
    expect((await server.compact(id)).families).toHaveLength(1)
    await server.undo(id, body.changeId)
    expect(contentOf()).toEqual(before)
  })

  it('un changement suivi d’un autre sur la même famille ne s’annule qu’après lui', async () => {
    const familyId = (await familyOf('jean')).id
    const first = (await server.relate(id, { kind: 'child', of: ids.pierre!, familyId, pedigree: 'birth', who: someone('Paul') })).body as EditAnswer
    const second = (await server.relate(id, { kind: 'pedigree', personId: first.personId!, familyId, pedigree: 'uncertain' })).body as EditAnswer
    expect((await familyOf('jean')).pedigrees).toEqual({ [first.personId!]: 'CHALLENGED' })
    expect((await server.history(id)).changes[0]!.records).toMatchObject([{ lines: [{ label: 'Filiation', before: 'de naissance', after: 'filiation incertaine' }] }])
    expect((await server.undo(id, first.changeId!)).status).toBe(409)
    expect((await server.undo(id, second.changeId!)).status).toBe(200)
    expect((await server.undo(id, first.changeId!)).status).toBe(200)
  })

  it('la racine ne se supprime pas tant qu’il reste quelqu’un', async () => {
    await server.call('PATCH', `/trees/${id}`, { rootId: ids.jean })
    const before = dumpTree(server.db, id)
    expect(await server.relate(id, { kind: 'delete', personId: ids.jean! })).toMatchObject({ status: 400, body: { error: expect.stringContaining('racine') } })
    expect(dumpTree(server.db, id)).toEqual(before)
  })
})

describe('commencer un arbre sans fichier', () => {
  const start = (tree: number, who: unknown = someone('Emma')) => server.call('POST', `/trees/${tree}/start`, who)

  it('la première personne devient la racine, et la suite se fait comme ailleurs', async () => {
    const tree = await server.createTree('Neuf')
    const { status, body } = await start(tree)
    expect(status).toBe(200)
    expect(body).toMatchObject({ tree: { root: { id: body.personId, name: 'Emma Témoin' }, job: null, import: { fileName: '', individuals: 1, families: 0 } } })
    expect((await server.relate(tree, { kind: 'parent', of: body.personId, familyId: null, pedigree: 'birth', who: someone('Paul') })).status).toBe(200)
    expect((await start(tree)).status).toBe(409)
    // Un fichier peut remplacer cet arbre plus tard, après confirmation.
    expect(await server.importFile(tree, file(...family))).toMatchObject({ state: 'confirm', preview: { edited: 3 } })
  })

  it('annuler la première personne vide l’arbre, la rétablir lui rend sa racine', async () => {
    const tree = await server.createTree('Neuf')
    const { body } = await start(tree)
    const undone = await server.undo(tree, body.changeId)
    expect(undone.body.tree).toMatchObject({ root: null, import: { individuals: 0 } })
    expect(await server.compact(tree)).toMatchObject({ people: [], families: [] })
    await server.undo(tree, undone.body.changeId)
    expect((await server.tree(tree)).root).toMatchObject({ id: body.personId })
  })

  it('refuse une personne sans nom, et un arbre déjà rempli', async () => {
    const tree = await server.createTree('Neuf')
    expect((await start(tree, someone('', { surname: '' }))).status).toBe(400)
    expect((await start(tree, {})).status).toBe(400)
    expect((await server.tree(tree)).import).toBeNull()
    expect((await start(id)).status).toBe(409)
  })
})
