import { describe, expect, it } from 'vitest'
import { family, person } from '../../tests/support/family.ts'
import { MemoryTree } from '../../tests/support/memory-tree.ts'
import { readActEdit, type ActEntry, type CitedPerson } from './act-entry.ts'
import { blankAct } from './acts.ts'
import type { NewPerson } from './relatives.ts'

const nothing = { date: '', place: '' }
const someone = (given: string, change: Partial<NewPerson> = {}): { person: NewPerson } =>
  ({ person: { given, surname: 'Témoin', sex: '', birth: nothing, isDead: false, death: nothing, ...change } })
const cited = (who: CitedPerson['who'], role: CitedPerson['role'], change: Partial<CitedPerson> = {}): CitedPerson =>
  ({ who, role, of: 0, life: '', job: '', words: '', ...change })
const entry = (change: Partial<Omit<ActEntry, 'event'>> & { event?: Partial<ActEntry['event']> }): ActEntry => ({
  actId: null, fields: blankAct(), other: nothing, people: [{ who: { id: 1 }, job: '' }], familyId: null, cited: [], quality: '3', ...change,
  event: { tag: 'BIRT', type: '', date: '', place: '', at: null, mode: 'cite', ...change.event },
})
const PHOTO = `${'1'.repeat(24)}.jpg`
const alone = () => new MemoryTree(...person('I1', 'Jean /Témoin/'))
/** Numéro de l'acte du changement, et ses lignes. */
const enter = (tree: MemoryTree, one: ActEntry, images: string[] = []) => {
  const { actId } = tree.act({ kind: 'enter', entry: one }, images)
  tree.expectSound()
  return { actId, xref: tree.records.get(actId)!.xref! }
}

describe('saisir un acte', () => {
  it('crée l’acte, son dépôt et son image, et cite l’acte sous l’événement', () => {
    const tree = alone()
    const fields = { ...blankAct(), repository: 'Archives de Testigny', callNumber: '3 E 12', view: '43', transcription: 'L’an dix' }
    const { actId, xref } = enter(tree, entry({ fields, event: { date: '12 mars 1802', place: 'Testigny' } }), [PHOTO])
    expect(tree.lines(1)).toEqual(['0 @I1@ INDI', '1 NAME Jean /Témoin/', '1 BIRT', '2 DATE 12 MAR 1802', '2 PLAC Testigny', `2 SOUR ${xref}`, '3 QUAY 3'])
    const lines = tree.lines(actId)
    expect(lines).toEqual(expect.arrayContaining(['1 TITL Naissance de Jean Témoin, 12 mars 1802', '2 CALN 3 E 12', '1 _VIEW 43', '1 TEXT L’an dix']))
    const ofTag = (tag: string) => [...tree.records.values()].filter((one) => one.tag === tag)
    expect(ofTag('REPO')).toHaveLength(1)
    expect(lines).toContain(`1 REPO ${ofTag('REPO')[0]!.xref}`)
    expect(lines).toContain(`1 OBJE ${ofTag('OBJE')[0]!.xref}`)
    // Le même dépôt, écrit un peu autrement, n'est pas recréé.
    enter(tree, entry({ fields: { ...fields, repository: 'archives de testigny' }, event: { tag: 'DEAT', date: '1850' } }))
    expect(ofTag('REPO')).toHaveLength(1)
  })

  it('confirme, corrige ou garde une autre version', () => {
    const withBirth = () => new MemoryTree(...person('I1', 'Jean /Témoin/'), '1 BIRT', '2 DATE 1802', '2 PLAC Testigny', '2 NOTE À vérifier')
    const confirmed = withBirth()
    enter(confirmed, entry({ event: { date: '12 mars 1802', at: 1, mode: 'cite' } }))
    expect(confirmed.lines(1)).toContain('2 DATE 1802')
    const corrected = withBirth()
    enter(corrected, entry({ event: { date: '12 mars 1802', at: 1, mode: 'correct' } }))
    expect(corrected.lines(1).slice(2, 6)).toEqual(['1 BIRT', '2 PLAC Testigny', '2 NOTE À vérifier', '2 DATE 12 MAR 1802'])
    const both = withBirth()
    enter(both, entry({ event: { date: '1803' } }))
    expect(both.lines(1).filter((line) => line.startsWith('2 DATE'))).toEqual(['2 DATE 1802', '2 DATE 1803'])
    expect(() => enter(withBirth(), entry({ event: { at: 7 } }))).toThrow('n’existe plus')
  })

  it('donne aussi la naissance avec un baptême, sans écraser un lieu connu', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'), '1 BIRT', '2 DATE 1802', '2 PLAC Le Moulin, Testigny')
    const { xref } = enter(tree, entry({ event: { tag: 'CHR', date: '13 mars 1802', place: 'Testigny' }, other: { date: '12 mars 1802', place: 'Testigny' } }))
    expect(tree.lines(1)).toEqual([
      '0 @I1@ INDI', '1 NAME Jean /Témoin/', '1 BIRT', '2 PLAC Le Moulin, Testigny', '2 DATE 12 MAR 1802', `2 SOUR ${xref}`, '3 QUAY 3',
      '1 CHR', '2 DATE 13 MAR 1802', '2 PLAC Testigny', `2 SOUR ${xref}`, '3 QUAY 3',
    ])
  })

  it('crée ou relie toutes les personnes citées, avec leur état et leur métier', () => {
    const tree = alone()
    const { xref } = enter(tree, entry({
      event: { tag: 'BIRT', date: '12 mars 1802', place: 'Testigny' },
      cited: [
        cited(someone('Paul'), 'father', { life: 'dead', job: 'meunier' }),
        cited(someone('Anne', { surname: 'Modèle' }), 'mother', { life: 'alive', job: 'fileuse' }),
        cited({ name: 'Le voisin' }, 'witness'),
        cited(someone('Luc'), 'declarant'),
      ],
    }))
    const byName = (name: string) => [...tree.records].find(([, one]) => one.children.some((child) => child.payload?.startsWith(name)))!
    const [paul, anne, luc] = [byName('Paul'), byName('Anne'), byName('Luc')]
    const birth = tree.lines(1).slice(tree.lines(1).indexOf('1 BIRT'))
    expect(birth).toEqual(expect.arrayContaining([
      `2 ASSO ${paul[1].xref}`, '3 ROLE FATH', '3 _LIFE DEAD', `2 ASSO ${anne[1].xref}`, '3 ROLE MOTH', '3 _LIFE ALIVE', '2 ASSO @VOID@', '3 PHRASE Le voisin', '3 ROLE WITN', '4 PHRASE déclarant',
    ]))
    // Un déclarant est en vie.
    expect(birth.filter((line) => line === '3 _LIFE ALIVE')).toHaveLength(2)
    expect(tree.lines(paul[0])).toEqual(expect.arrayContaining(['1 SEX M', '1 OCCU meunier', `2 SOUR ${xref}`]))
    // Le métier d'un défunt n'est pas celui du jour de l'acte.
    expect(tree.lines(paul[0]).some((line) => line.startsWith('2 DATE'))).toBe(false)
    expect(tree.lines(anne[0])).toEqual(expect.arrayContaining(['1 OCCU fileuse', '2 DATE 12 MAR 1802']))
    expect(new Set(tree.links().map(({ individual, role }) => `${individual} ${role}`))).toEqual(new Set([`${paul[0]} partner`, `${anne[0]} partner`, '1 child']))
    expect(tree.links().some(({ individual }) => individual === luc[0])).toBe(false)
    expect(new Set(tree.links().map((one) => one.family)).size).toBe(1)
  })

  it('ne relie pas deux fois des parents déjà connus, et refuse un troisième', () => {
    const tree = new MemoryTree(...family)
    const before = tree.links()
    enter(tree, entry({ people: [{ who: { id: 3 }, job: '' }], cited: [cited({ id: 1 }, 'father'), cited({ id: 2 }, 'mother')] }))
    expect(tree.links()).toEqual(before)
    expect(() => enter(tree, entry({ people: [{ who: { id: 3 }, job: '' }], cited: [cited(someone('Autre'), 'father')] }))).toThrow('déjà un autre parent')
  })

  it('complète un couple où il manque un parent', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Anne /Modèle/'), '1 SEX F', '0 @F1@ FAM', '1 WIFE @I2@', '1 CHIL @I1@')
    enter(tree, entry({ cited: [cited(someone('Paul'), 'father')] }))
    expect(tree.links()).toHaveLength(3)
    expect(new Set(tree.links().map((one) => one.family)).size).toBe(1)
  })

  it('ne suppose pas le sexe d’un époux quand il n’est pas indiqué', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'), '1 SEX M', ...person('I2', 'Zoé /Modèle/'))
    enter(tree, entry({ event: { tag: 'MARR', date: '1812' }, people: [{ who: { id: 1 }, job: '' }, { who: { id: 2 }, job: '' }], cited: [cited(someone('Marc'), 'father', { of: 1 })] }))
    const wedding = [...tree.records.values()].find((one) => one.children.some(({ tag }) => tag === 'MARR'))!
    expect(tree.lines(tree.idOf(wedding.xref!)!)).toContain('4 PHRASE père d’un des époux')
  })

  it('range un mariage dans l’union des deux époux, avec les parents de chacun', () => {
    const tree = new MemoryTree(...person('I1', 'Jean /Témoin/'), '1 SEX M', ...person('I2', 'Rose /Modèle/'), '1 SEX F')
    const both = [{ who: { id: 1 }, job: 'meunier' }, { who: { id: 2 }, job: '' }]
    enter(tree, entry({
      event: { tag: 'MARR', date: '3 FEB 1812' }, people: both,
      cited: [cited(someone('Paul'), 'father', { life: 'dead' }), cited(someone('Marc', { surname: 'Modèle' }), 'father', { of: 1, life: 'alive' })],
    }))
    const wedding = [...tree.records.values()].find((one) => one.children.some(({ tag }) => tag === 'MARR'))!
    const id = tree.idOf(wedding.xref!)!
    expect(tree.lines(id)).toEqual(expect.arrayContaining(['1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '2 DATE 3 FEB 1812', '4 PHRASE père de l’époux', '4 PHRASE père de l’épouse']))
    expect(tree.lines(1)).toContain('1 OCCU meunier')
    // Un second acte du même couple rejoint la même union.
    enter(tree, entry({ event: { tag: 'MARC', date: '1 FEB 1812' }, people: both }))
    expect(tree.lines(id)).toContain('1 MARC')
    expect(tree.lines(1).filter((line) => line.startsWith('1 OCCU'))).toHaveLength(1)
  })

  it('refuse une personne citée deux fois comme sujet, un sujet de trop et un nom vide', () => {
    expect(() => enter(alone(), entry({ cited: [cited({ id: 1 }, 'witness')] }))).toThrow('à la fois')
    expect(() => enter(alone(), entry({ people: [] }))).toThrow('Choisis la personne')
    expect(() => enter(alone(), entry({ people: [{ who: { id: 1 }, job: '' }, { who: someone('Rose'), job: '' }] }))).toThrow('Choisis la personne')
    expect(() => enter(alone(), entry({ cited: [cited({ name: '' }, 'witness')] }))).toThrow('nom')
    expect(() => enter(alone(), entry({ cited: [cited({ name: 'Paul' }, 'witness', { of: 1 })] }))).toThrow('reliée')
  })

  it('refuse un lien de parenté impossible', () => {
    const tree = new MemoryTree(...family)
    // Jean est le fils de Pierre : il ne peut pas être son père.
    expect(() => enter(tree, entry({ cited: [cited({ id: 3 }, 'father')] }))).toThrow()
  })
})

describe('images déposées', () => {
  it('attendent leur contenu, puis se complètent', () => {
    const tree = alone()
    const { actId } = tree.act({ kind: 'deposit', title: 'IMG 12' }, [PHOTO])
    const xref = tree.records.get(actId)!.xref
    expect(tree.lines(actId).slice(0, 2)).toEqual([`0 ${xref} SOUR`, '1 TITL IMG 12'])
    expect(tree.lines(1).join()).not.toContain('SOUR')
    enter(tree, entry({ actId, fields: { ...blankAct(), title: 'Naissance de Jean' }, event: { date: '1802' } }))
    expect(tree.lines(actId)).toEqual(expect.arrayContaining(['1 TITL Naissance de Jean', expect.stringMatching(/^1 OBJE/)]))
    expect(tree.lines(1)).toContain(`2 SOUR ${xref}`)
    expect(() => tree.act({ kind: 'deposit', title: '' })).toThrow('image')
  })
})

describe('modifier et supprimer un acte', () => {
  const ready = () => {
    const tree = alone()
    const { actId, xref } = enter(tree, entry({ event: { date: '1802' }, cited: [cited(someone('Paul'), 'father', { job: 'meunier' })] }), [PHOTO])
    return { tree, actId, xref, image: tree.photos.values().next().value! }
  }

  it('change ses champs et retire une image, avec son enregistrement', () => {
    const { tree, actId, image } = ready()
    tree.act({ kind: 'update', actId, fields: { ...blankAct(), title: 'Autre titre' }, removed: [image] })
    expect(tree.lines(actId).slice(1)).toEqual(['1 TITL Autre titre'])
    expect(tree.records.has(image)).toBe(false)
    expect(() => tree.act({ kind: 'update', actId, fields: blankAct(), removed: [] })).toThrow('titre')
  })

  it('retire ses citations partout, et garde ce que l’acte a appris', () => {
    const { tree, actId, xref, image } = ready()
    tree.act({ kind: 'delete', actId })
    expect(tree.records.has(actId) || tree.records.has(image)).toBe(false)
    expect([...tree.records.keys()].flatMap((id) => tree.lines(id)).some((line) => line.includes(xref))).toBe(false)
    expect(tree.lines(1)).toEqual(expect.arrayContaining(['1 BIRT', '2 DATE 1802', '3 ROLE FATH']))
    tree.expectSound()
  })

  it('garde une image qu’une autre fiche montre', () => {
    const { tree, actId, image } = ready()
    const xref = tree.records.get(image)!.xref!
    const jean = tree.records.get(1)!
    tree.records.set(1, { ...jean, children: [...jean.children, { tag: 'OBJE', pointer: xref, children: [] } as never] })
    tree.act({ kind: 'delete', actId })
    expect(tree.records.has(image)).toBe(true)
  })
})

describe('demande venue du navigateur', () => {
  it('est lue champ par champ', () => {
    const edit = { kind: 'enter', entry: entry({ cited: [cited(someone('Paul'), 'father', { life: 'dead' }), cited({ name: ' Le voisin ' }, 'witness')] }) }
    const read = readActEdit(JSON.parse(JSON.stringify(edit)))
    expect(read).toMatchObject({ kind: 'enter', entry: { cited: [{ role: 'father', life: 'dead' }, { who: { name: 'Le voisin' } }] } })
    expect(readActEdit({ kind: 'deposit', title: 'A' })).toEqual({ kind: 'deposit', title: 'A' })
    expect(readActEdit({ kind: 'delete', actId: 4 })).toEqual({ kind: 'delete', actId: 4 })
  })
  it('est refusée si elle est mal formée', () => {
    const with1 = (change: object) => readActEdit({ kind: 'enter', entry: { ...entry({}), ...change } })
    expect(with1({})).toBeDefined()
    expect(with1({ quality: '9' })).toBeUndefined()
    expect(with1({ actId: 'x' })).toBeUndefined()
    expect(with1({ event: { ...entry({}).event, tag: 'NAME' } })).toBeUndefined()
    expect(with1({ cited: [cited({ id: 2 }, 'boss' as never)] })).toBeUndefined()
    expect(with1({ cited: [cited({ id: 2 }, 'witness', { life: 'maybe' as never })] })).toBeUndefined()
    expect(readActEdit({ kind: 'update', actId: 1, fields: {}, removed: [] })).toBeUndefined()
    expect(readActEdit(null)).toBeUndefined()
  })
})
