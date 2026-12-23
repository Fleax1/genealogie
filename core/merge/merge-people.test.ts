import { describe, expect, it } from 'vitest'
import { MemoryTree as Tree } from '../../tests/support/memory-tree.ts'
import { family, person } from '../../tests/support/family.ts'
import { mergePeople, readMerge, type MergeChoices } from './merge-people.ts'

const names = (tree: Tree, id: number) => tree.lines(id).filter((line) => line.startsWith('1 NAME'))
const plan = (tree: Tree, keptId: number, otherId: number, choices: MergeChoices = {}) => mergePeople(tree.store(), { keptId, otherId, choices })
/** Fusionne, puis vérifie que rien ne cite plus la fiche retirée. */
function merge(tree: Tree, keptId: number, otherId: number, choices: MergeChoices = {}) {
  const gone = tree.records.get(otherId)!.xref!
  const result = plan(tree, keptId, otherId, choices)
  expect(result.pending).toEqual([])
  tree.write(result.records)
  expect(tree.records.has(otherId)).toBe(false)
  expect([...tree.records.keys()].flatMap((id) => tree.lines(id)).filter((line) => line.includes(gone))).toEqual([])
  tree.expectSound()
  return result
}
const rowOf = (tree: Tree, label: string, other = 2, choices: MergeChoices = {}) => plan(tree, 1, other, choices).rows.find((row) => row.label === label)
const two = (first: string[], second: string[]) => new Tree(...person('I1', 'Jean /Témoin/'), ...first, ...person('I2', 'Jean /Témoin/'), ...second)

describe('une information par ligne', () => {
  it('réunit ce que chaque fiche est seule à dire, sans rien demander', () => {
    const tree = two(['1 SEX M', '1 BIRT', '2 DATE 1802', '1 OCCU meunier', '1 _FILAE 12'], ['1 SEX U', '1 BIRT', '2 PLAC Testigny', '2 SOUR @S1@', '1 DEAT', '2 DATE 1850', '1 OCCU maire', '1 NOTE Vu', '1 _GENEANET 7', '0 @S1@ SOUR', '1 TITL Registre fictif'])
    expect(plan(tree, 1, 2).rows.filter(({ options }) => options)).toEqual([])
    merge(tree, 1, 2)
    expect(tree.lines(1)).toEqual([
      '0 @I1@ INDI', '1 NAME Jean /Témoin/', '1 SEX M', '1 BIRT', '2 DATE 1802', '2 PLAC Testigny', '2 SOUR @S1@', '1 OCCU meunier', '1 OCCU maire', '1 _FILAE 12',
      '1 DEAT', '2 DATE 1850', '1 NOTE Vu', '1 _GENEANET 7',
    ])
  })

  it('ne répète pas ce que les deux fiches disent', () => {
    const own = ['1 BIRT', '2 DATE 1802', '2 SOUR @S1@', '3 PAGE vue 4', '1 OCCU meunier', '1 NOTE Vu', '1 SOUR @S1@']
    const tree = two(own, [...own.map((line) => line.replace('OCCU meunier', 'OCCU Meunier')), '2 QUAY 3', '0 @S1@ SOUR', '1 TITL Registre fictif'])
    const { rows } = plan(tree, 1, 2)
    expect(rows.find(({ label }) => label === 'Naissance')).toMatchObject({ kept: ['1802'], other: ['1802'] })
    merge(tree, 1, 2)
    expect(tree.lines(1)).toEqual(['0 @I1@ INDI', '1 NAME Jean /Témoin/', '1 BIRT', '2 DATE 1802', '2 SOUR @S1@', '3 PAGE vue 4', '1 OCCU meunier', '1 NOTE Vu', '1 SOUR @S1@', '2 QUAY 3'])
  })

  it('demande laquelle garder quand deux dates se contredisent, et ne choisit pas seule', () => {
    const make = () => two(['1 BIRT', '2 DATE 1802', '2 PLAC Testigny'], ['1 BIRT', '2 DATE 1804', '2 NOTE Vu', '2 _TAG x'])
    expect(rowOf(make(), 'Naissance')).toEqual({ key: 'BIRT', label: 'Naissance', kept: ['1802, Testigny'], other: ['1804'], options: ['kept', 'other', 'both'] })
    expect(plan(make(), 1, 2).pending).toEqual(['BIRT'])
    const after = (side: 'kept' | 'other' | 'both') => {
      const tree = make()
      merge(tree, 1, 2, { BIRT: side })
      return tree.lines(1).slice(2)
    }
    // Les notes et les sources suivent toujours, et un lieu que l'autre seule donne aussi.
    expect(after('kept')).toEqual(['1 BIRT', '2 DATE 1802', '2 PLAC Testigny', '2 NOTE Vu', '2 _TAG x'])
    expect(after('other')).toEqual(['1 BIRT', '2 DATE 1804', '2 NOTE Vu', '2 _TAG x', '2 PLAC Testigny'])
    expect(after('both')).toEqual(['1 BIRT', '2 DATE 1802', '2 PLAC Testigny', '1 BIRT', '2 DATE 1804', '2 NOTE Vu', '2 _TAG x'])
  })

  it('propose la date la plus précise quand elle est dans l’autre', () => {
    expect(rowOf(two(['1 BIRT', '2 DATE 1802'], ['1 BIRT', '2 DATE 12 MAR 1802']), 'Naissance')).toMatchObject({ initial: 'other' })
    expect(rowOf(two(['1 BIRT', '2 DATE 12 MAR 1802'], ['1 BIRT', '2 DATE ABT 1800']), 'Naissance')).toMatchObject({ initial: 'kept' })
    // Le lieu, lui, se contredit : à l'utilisateur de dire.
    expect(rowOf(two(['1 BIRT', '2 DATE 1802', '2 PLAC Testigny'], ['1 BIRT', '2 DATE 12 MAR 1802', '2 PLAC Bourg-Modèle']), 'Naissance')!.initial).toBeUndefined()
    // « Après » n'est qu'une borne : une vraie date l'emporte.
    expect(rowOf(two(['1 DEAT', '2 DATE AFT 1840'], ['1 DEAT', '2 DATE 1850']), 'Décès')).toMatchObject({ initial: 'other' })
  })

  it('garde un nom écarté comme autre nom, sauf demande contraire', () => {
    const make = () => new Tree(...person('I1', 'Jean /Témoin/'), '2 NICK Petit', ...person('I2', 'Jean Marie /Témoing/'), '2 SOUR @S1@', '0 @S1@ SOUR', '1 TITL Registre fictif')
    expect(rowOf(make(), 'Nom')).toMatchObject({ options: ['kept', 'other', 'both'], initial: 'both' })
    const after = (side: 'kept' | 'other' | 'both') => {
      const tree = make()
      merge(tree, 1, 2, { NAME: side })
      return names(tree, 1)
    }
    expect([after('kept'), after('other'), after('both')]).toEqual([['1 NAME Jean /Témoin/'], ['1 NAME Jean Marie /Témoing/'], ['1 NAME Jean /Témoin/', '1 NAME Jean Marie /Témoing/']])
    // Un prénom de plus : le nom le plus complet est proposé.
    expect(rowOf(new Tree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Jean Marie /Témoin/')), 'Nom')).toMatchObject({ initial: 'other' })
    expect(rowOf(new Tree(...person('I1', 'Anne /Fictif/'), ...person('I2', 'Anne //')), 'Nom')).toMatchObject({ initial: 'kept' })
  })

  it('un sexe contraire et un portrait se choisissent, sans garder les deux', () => {
    const [a, b] = ['1'.repeat(24), '2'.repeat(24)]
    const tree = two(['1 SEX M', `1 _PORTRAIT photos/${a}.jpg`], ['1 SEX F', `1 _PORTRAIT photos/${b}.jpg`])
    expect(rowOf(tree, 'Sexe')).toMatchObject({ options: ['kept', 'other'] })
    expect(rowOf(tree, 'Portrait')).toMatchObject({ options: ['kept', 'other'], initial: 'kept' })
    merge(tree, 1, 2, { SEX: 'other', _PORTRAIT: 'other' })
    expect(tree.lines(1).slice(2)).toEqual(['1 SEX F', `1 _PORTRAIT photos/${b}.jpg`])
  })

  it('« jamais eu lieu » et un événement ne se gardent pas ensemble', () => {
    const tree = two(['1 NO DEAT'], ['1 DEAT', '2 DATE 1850'])
    expect(rowOf(tree, 'Décès')).toMatchObject({ options: ['kept', 'other'] })
    merge(tree, 1, 2, { DEAT: 'other' })
    expect(tree.lines(1).slice(2)).toEqual(['1 DEAT', '2 DATE 1850'])
  })

  it('refuse un choix inconnu', () => {
    const tree = two(['1 SEX M'], ['1 SEX F'])
    expect(plan(tree, 1, 2, { SEX: 'both' }).pending).toEqual(['SEX'])
    expect(plan(tree, 1, 2, { AUTRE: 'kept', SEX: 'kept' }).pending).toEqual([])
  })
})

describe('liens de famille', () => {
  it('reprend les liens de l’autre fiche, et tout ce qui la cite', () => {
    const tree = new Tree(
      ...person('I1', 'Jean /Témoin/', '1802'), ...person('I2', 'Pierre /Témoin/'), ...person('I3', 'Jean /Témoin/', '1802'), '1 FAMC @F1@', '2 PEDI ADOPTED',
      ...person('I4', 'Rose /Modèle/'), '1 BIRT', '2 ASSO @I3@', '3 ROLE GODP', '1 ASSO @I3@', '2 ROLE FRIEND',
      '0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I3@',
    )
    merge(tree, 1, 3)
    expect(tree.lines(1).slice(-2)).toEqual(['1 FAMC @F1@', '2 PEDI ADOPTED'])
    expect(tree.lines(4)).toEqual(['0 @I4@ INDI', '1 NAME Rose /Modèle/', '1 BIRT', '2 ASSO @I1@', '3 ROLE GODP', '1 ASSO @I1@', '2 ROLE FRIEND'])
    expect(tree.lines(5)).toEqual(['0 @F1@ FAM', '1 HUSB @I2@', '1 CHIL @I1@'])
  })

  /** Pierre (1 et 2), mari d'Anne (3), avec un fils dans chaque union (4 et 5). */
  const unions = (first: string[] = [], second: string[] = []) => new Tree(
    ...person('I1', 'Pierre /Témoin/'), ...person('I2', 'Pierre /Témoin/'), ...person('I3', 'Anne /Fictif/'), ...person('I4', 'Jean /Témoin/', '1802'), ...person('I5', 'Louis /Témoin/', '1800'), '1 FAMC @F2@', '2 PEDI ADOPTED',
    '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I3@', '1 CHIL @I4@', ...first, '0 @F2@ FAM', '1 HUSB @I2@', '1 WIFE @I3@', '1 CHIL @I5@', ...second,
  )
  it('deux unions du même couple n’en font plus qu’une, avec tous les enfants', () => {
    const tree = unions(['1 MARR', '2 DATE 1799'], ['1 MARR', '2 PLAC Testigny', '1 NOTE Vu'])
    const { rows } = merge(tree, 1, 2)
    expect(rows.find(({ label }) => label === 'Mariage avec Anne Fictif')).toMatchObject({ kept: ['1799'], other: ['Testigny'] })
    expect(tree.records.has(7)).toBe(false)
    expect(tree.lines(6)).toEqual(['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I3@', '1 CHIL @I5@', '1 CHIL @I4@', '1 MARR', '2 DATE 1799', '2 PLAC Testigny', '1 NOTE Vu'])
    expect(tree.lines(5).slice(-2)).toEqual(['1 FAMC @F1@', '2 PEDI ADOPTED'])
    expect(tree.lines(3).filter((line) => line.includes('FAMS'))).toEqual(['1 FAMS @F1@'])
  })

  it('deux mariages du même couple se départagent aussi', () => {
    const make = () => unions(['1 MARR', '2 DATE 1799'], ['1 MARR', '2 DATE 1801'])
    const { pending: [key] } = plan(make(), 1, 2)
    const tree = make()
    merge(tree, 1, 2, { [key!]: 'other' })
    expect(tree.lines(6).slice(-2)).toEqual(['1 MARR', '2 DATE 1801'])
  })

  it('garde deux unions avec deux conjoints différents', () => {
    const tree = new Tree(...person('I1', 'Pierre /Témoin/'), ...person('I2', 'Pierre /Témoin/'), ...person('I3', 'Anne /Fictif/'), ...person('I4', 'Rose /Modèle/'), '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I3@', '0 @F2@ FAM', '1 HUSB @I2@', '1 WIFE @I4@')
    merge(tree, 1, 2)
    expect(tree.lines(1).filter((line) => line.includes('FAMS'))).toEqual(['1 FAMS @F1@', '1 FAMS @F2@'])
  })

  it('deux enfants du même couple : un seul reste', () => {
    const tree = new Tree(...family.slice(0, -4), ...person('I4', 'Jean /Témoin/', '12 MAR 1802'), '1 FAMC @F1@', '2 PEDI BIRTH', ...family.slice(-4), '1 CHIL @I4@')
    merge(tree, 3, 4, { BIRT: 'other' })
    expect(tree.lines(5)).toEqual(['0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@'])
    expect(tree.lines(3).slice(-2)).toEqual(['1 FAMC @F1@', '2 PEDI BIRTH'])
  })

  /** Jean (1 et 2), enfant de Pierre (3) d'un côté, de Paul (4) de l'autre. */
  const parents = () => new Tree(...person('I1', 'Jean /Témoin/'), ...person('I2', 'Jean /Témoin/'), ...person('I3', 'Pierre /Témoin/'), ...person('I4', 'Paul /Témoin/'), ...person('I5', 'Zoé /Témoin/'), '0 @F1@ FAM', '1 HUSB @I3@', '1 CHIL @I1@', '1 CHIL @I5@', '0 @F2@ FAM', '1 HUSB @I4@', '1 CHIL @I2@')
  it('demande quels parents garder s’ils diffèrent', () => {
    expect(rowOf(parents(), 'Parents')).toEqual({ key: 'parents', label: 'Parents', kept: ['Pierre Témoin'], other: ['Paul Témoin'], options: ['kept', 'other', 'both'] })
    const linksAfter = (side: 'kept' | 'other' | 'both') => {
      const tree = parents()
      merge(tree, 1, 2, { parents: side })
      return tree.lines(1).filter((line) => line.includes('FAMC'))
    }
    expect([linksAfter('kept'), linksAfter('other'), linksAfter('both')]).toEqual([['1 FAMC @F1@'], ['1 FAMC @F2@'], ['1 FAMC @F1@', '1 FAMC @F2@']])
  })

  it('un père seul rejoint le couple qu’il forme, si la famille ne parle que de cet enfant', () => {
    const tree = new Tree(...family, ...person('I5', 'Jean /Témoin/'), '0 @F2@ FAM', '1 HUSB @I1@', '1 CHIL @I5@')
    expect(plan(tree, 3, 5).rows.find(({ key }) => key === 'parents')?.options).toBeUndefined()
    merge(tree, 3, 5)
    expect(tree.records.has(6)).toBe(false)
    expect(tree.lines(3).filter((line) => line.includes('FAMC'))).toEqual(['1 FAMC @F1@'])
  })

  it('refuse un couple, un parent et son enfant, un aïeul, la même fiche', () => {
    expect(() => plan(new Tree(...family), 1, 2)).toThrow('forment un couple')
    expect(() => plan(new Tree(...family), 1, 3)).toThrow('propre ancêtre')
    expect(() => plan(new Tree(...family), 3, 1)).toThrow('propre ancêtre')
    expect(() => plan(new Tree(...family), 1, 1)).toThrow('deux personnes')
    expect(() => plan(new Tree(...family), 1, 99)).toThrow('plus dans l’arbre')
  })

  it('ne garde pas « peut-être la même personne », devenu inutile', () => {
    const tree = two(['1 ALIA @I2@', '1 ASSO @I2@', '2 ROLE NGHBR'], ['1 ALIA @I1@'])
    merge(tree, 1, 2)
    expect(tree.lines(1)).toEqual(['0 @I1@ INDI', '1 NAME Jean /Témoin/', '1 ASSO @VOID@', '2 PHRASE Jean Témoin', '2 ROLE NGHBR'])
  })
})

describe('lecture d’une demande', () => {
  it('n’accepte que deux personnes et des choix connus', () => {
    expect(readMerge({ keptId: 1, otherId: 2, choices: { BIRT: 'kept', '12.MARR': 'both' } })).toEqual({ keptId: 1, otherId: 2, choices: { BIRT: 'kept', '12.MARR': 'both' } })
    for (const wrong of [null, {}, { keptId: 1, otherId: 1, choices: {} }, { keptId: 1, otherId: 2 }, { keptId: 1, otherId: 2, choices: { BIRT: 'autre' } }, { keptId: 1, otherId: 2, choices: [] }]) expect(readMerge(wrong)).toBeUndefined()
  })
})
