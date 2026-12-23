import { describe, expect, it } from 'vitest'
import { encode, parse } from '../../tests/support/gedcom.ts'
import { generateTree } from '../../tests/support/tree.ts'
import { parseGedcom } from '../gedcom/parse.ts'
import { projectTree, type ProjectedTree } from '../gedcom/project.ts'
import { matchIndividuals, matchRecords, type MatchableRecord } from './reimport.ts'

const tree = (...lines: string[]) => projectTree(parse('7.0', ...lines))
const keyOf = (projected: ProjectedTree, xref: string) => projected.individuals.find((one) => one.xref === xref)!.key

/** Résultat lisible : identifiants du fichier à la place des clés. */
function match(before: string[], after: string[], ...anchored: string[]) {
  const [old, next] = [tree(...before), tree(...after)]
  const xref = (projected: ProjectedTree, key: string) => projected.individuals.find((one) => one.key === key)!.xref!
  const result = matchIndividuals(old, next, new Set(anchored.map((one) => keyOf(old, one))))
  return {
    matches: Object.fromEntries([...result.matches].map(([from, to]) => [xref(old, from), xref(next, to)])),
    doubts: result.doubts.map(({ key, candidates }) => [xref(old, key), candidates.map((one) => xref(next, one))]),
    lost: result.lost.map((key) => xref(old, key)),
  }
}

const person = (id: string, name: string, birth?: string, ...more: string[]) => [
  `0 @${id}@ INDI`, `1 NAME ${name}`, ...(birth ? ['1 BIRT', `2 DATE ${birth}`] : []), ...more,
]
const family = (id: string, husband: string, wife: string, ...children: string[]) => [
  `0 @${id}@ FAM`, `1 HUSB @${husband}@`, `1 WIFE @${wife}@`, ...children.map((child) => `1 CHIL @${child}@`),
]

/** Un couple et deux enfants. La racine est I3. */
const base = [
  ...person('I1', 'Pierre /Témoin/', '1770', '1 SEX M'),
  ...person('I2', 'Anne /Fictif/', '1775', '1 SEX F'),
  ...person('I3', 'Jean /Témoin/', '12 MAR 1802', '1 SEX M'),
  ...person('I4', 'Rose /Témoin/', '5 MAY 1806', '1 SEX F'),
  ...family('F1', 'I1', 'I2', 'I3', 'I4'),
]
const replace = (from: string, to: string) => base.map((line) => (line === from ? to : line))

describe('même identifiant', () => {
  it('rattache tout le monde quand le fichier est identique', () => {
    expect(match(base, base, '@I3@')).toEqual({
      matches: { '@I1@': '@I1@', '@I2@': '@I2@', '@I3@': '@I3@', '@I4@': '@I4@' }, doubts: [], lost: [],
    })
  })

  it.each([
    ['le prénom', replace('1 NAME Jean /Témoin/', '1 NAME Mathurin /Témoin/')],
    ['le nom', replace('1 NAME Jean /Témoin/', '1 NAME Jean /Tesmoing/')],
    ['tout le nom', replace('1 NAME Jean /Témoin/', '1 NAME Mathurin /Gabarit/')],
    ['la date', replace('2 DATE 12 MAR 1802', '2 DATE 4 JUN 1812')],
    ['le sexe', base.map((line, index) => (index === base.indexOf('1 NAME Jean /Témoin/') + 3 ? '1 SEX F' : line))],
    ['le nom de toute la famille', base.map((line) => line.replace('/Témoin/', '/Tesmoing/'))],
  ])('garde le rattachement quand on corrige %s', (_, after) => {
    const { matches, doubts } = match(base, after, '@I3@')
    expect(matches['@I3@']).toBe('@I3@')
    expect(doubts).toEqual([])
  })

  it('garde une personne sans famille dont la date est corrigée', () => {
    expect(match(person('I1', 'Jean /Témoin/', '1802'), person('I1', 'Jean /Témoin/', '1840'), '@I1@').matches).toEqual({ '@I1@': '@I1@' })
  })

  it('garde une personne sans nom ni date', () => {
    expect(match(['0 @I1@ INDI'], ['0 @I1@ INDI'], '@I1@').matches).toEqual({ '@I1@': '@I1@' })
  })

  it('demande quand le nom et la date changent, faute de meilleure piste', () => {
    const after = replace('1 NAME Jean /Témoin/', '1 NAME Mathurin /Témoin/').map((line) => (line === '2 DATE 12 MAR 1802' ? '2 DATE 1830' : line))
    expect(match(base, after, '@I3@').doubts).toEqual([['@I3@', ['@I3@']]])
  })

  it('demande quand seul un nom sans rapport reste pour comparer', () => {
    expect(match(person('I1', 'Jean /Témoin/'), person('I1', 'Rose /Gabarit/'), '@I1@').doubts).toEqual([['@I1@', ['@I1@']]])
  })
})

describe('identifiant changé', () => {
  it('retrouve chacun par nom, dates et famille quand tout est renuméroté', () => {
    // I3 devient I4 et I4 devient I3 : frère et sœur échangés, mêmes parents.
    const swap: Record<string, string> = { I1: 'I2', I2: 'I1', I3: 'I4', I4: 'I3' }
    const after = base.map((line) => line.replace(/@(I\d)@/, (_, id: string) => `@${swap[id]}@`))
    expect(match(base, after, '@I3@')).toEqual({
      matches: { '@I1@': '@I2@', '@I2@': '@I1@', '@I3@': '@I4@', '@I4@': '@I3@' }, doubts: [], lost: [],
    })
  })

  it('retrouve chacun quand les identifiants sont tous nouveaux', () => {
    const after = base.map((line) => line.replace(/@I(\d)@/, '@P$1@'))
    expect(match(base, after, '@I3@').matches['@I3@']).toBe('@P3@')
  })

  it('demande de choisir entre deux homonymes', () => {
    const before = person('I1', 'Jean /Témoin/', '1802')
    const after = [...person('P1', 'Jean /Témoin/', '1802'), ...person('P2', 'Jean /Témoin/', 'ABT 1803')]
    expect(match(before, after, '@I1@')).toEqual({ matches: {}, doubts: [['@I1@', ['@P1@', '@P2@']]], lost: [] })
  })

  it('demande quand seul le nom correspond', () => {
    expect(match(person('I1', 'Jean /Témoin/', '1802'), person('P1', 'Jean /Témoin/'), '@I1@').doubts).toEqual([['@I1@', ['@P1@']]])
  })

  it('demande quand l’identifiant et le nom ont changé, mais ni la date ni la famille', () => {
    const after = replace('1 NAME Jean /Témoin/', '1 NAME Mathurin /Témoin/').map((line) => line.replace('@I3@', '@P9@'))
    expect(match(base, after, '@I3@').doubts).toEqual([['@I3@', ['@P9@']]])
  })

  it('ne propose pas une personne déjà reconnue comme une autre', () => {
    const after = [...person('I1', 'Rose /Gabarit/', '1700'), ...person('I2', 'Jean /Témoin/', '1802')]
    const before = [...person('I1', 'Jean /Témoin/', '1802'), ...person('I2', 'Jean /Témoin/', '1802')]
    expect(match(before, after, '@I1@')).toMatchObject({ matches: { '@I2@': '@I2@' }, lost: ['@I1@'], doubts: [] })
  })
})

describe('identifiant repris par une autre personne', () => {
  it('ne suit pas l’identifiant et retrouve la bonne personne', () => {
    const before = person('I1', 'Jean /Témoin/', '1802', '1 SEX M')
    const after = [...person('I1', 'Rose /Gabarit/', '1700', '1 SEX F'), ...person('I2', 'Jean /Témoin/', '1802', '1 SEX M')]
    expect(match(before, after, '@I1@').matches).toEqual({ '@I1@': '@I2@' })
  })

  it('signale la disparition si la bonne personne n’est plus là', () => {
    const before = person('I1', 'Jean /Témoin/', '1802')
    expect(match(before, person('I1', 'Rose /Gabarit/', '1700'), '@I1@')).toEqual({ matches: {}, doubts: [], lost: ['@I1@'] })
  })

  it('demande quand un homonyme parfait est apparu sous un autre identifiant', () => {
    const before = person('I1', 'Jean /Témoin/', '1802')
    const after = [...person('I1', 'Jean /Témoin/', '1840'), ...person('I2', 'Jean /Témoin/', '1802')]
    expect(match(before, after, '@I1@').doubts).toEqual([['@I1@', ['@I1@', '@I2@']]])
  })
})

describe('personne sans réglage', () => {
  it('un doute ne pose pas de question : elle est comptée comme disparue', () => {
    expect(match(person('I1', 'Jean /Témoin/'), person('I1', 'Rose /Gabarit/'))).toEqual({ matches: {}, doubts: [], lost: ['@I1@'] })
  })
})

describe('ensemble du rattachement', () => {
  it('ne donne jamais la même personne à deux anciennes fiches', () => {
    const before = [...person('I1', 'Jean /Témoin/', '1802'), ...person('I2', 'Jean /Témoin/', '1802')]
    const { matches } = match(before, person('P1', 'Jean /Témoin/', '1802'))
    expect(Object.keys(matches).length).toBeLessThanOrEqual(1)
  })

  it('rattache 50 000 individus en quelques secondes, renumérotés ou non', () => {
    const { gedcom } = generateTree({ individuals: 50_000 })
    const old = projectTree(parseGedcom(encode(gedcom)))
    const renumbered = projectTree(parseGedcom(encode(gedcom.replace(/@I(\d+)@/g, (_, id: string) => `@P${id}@`))))
    const start = performance.now()
    const same = matchIndividuals(old, old, new Set())
    expect(same.matches.size).toBe(50_000)
    const { matches } = matchIndividuals(old, renumbered, new Set([old.individuals[1234]!.key]))
    expect(matches.size).toBeGreaterThan(49_000)
    expect([...matches].every(([from, to]) => from.replace('@I', '@P') === to)).toBe(true)
    expect(performance.now() - start).toBeLessThan(15_000)
  }, 30_000)
})

describe('autres enregistrements', () => {
  const people = new Map([['p', 'P'], ['m', 'M'], ['e', 'E']])
  const old: MatchableRecord[] = [
    { key: 'F', kind: 'FAM', xref: '@F1@', partners: ['P', 'M'], children: ['E'] },
    { key: 'S', kind: 'SOUR', xref: '@S1@' },
  ]
  const run = (...after: MatchableRecord[]) => Object.fromEntries(matchRecords(old, after, people))

  it('suit l’identifiant, sans confondre les types', () => {
    expect(run({ key: 's', kind: 'SOUR', xref: '@S1@' }, { key: 'o', kind: 'OBJE', xref: '@S1@' })).toEqual({ s: 'S' })
  })

  it('garde une famille qui a gagné ou perdu un membre', () => {
    expect(run({ key: 'f', kind: 'FAM', xref: '@F1@', partners: ['p'], children: ['x', 'y'] })).toEqual({ f: 'F' })
  })

  it('ne suit pas l’identifiant vers une famille sans membre commun, et retrouve le couple', () => {
    expect(
      run(
        { key: 'autre', kind: 'FAM', xref: '@F1@', partners: ['x', 'y'] },
        { key: 'f', kind: 'FAM', xref: '@F2@', partners: ['m', 'p'] },
      ),
    ).toEqual({ f: 'F' })
  })

  it('retrouve un parent seul par son enfant', () => {
    const lone: MatchableRecord = { key: 'L', kind: 'FAM', xref: '@NF9@', partners: ['P'], children: ['E'] }
    const find = (partners: string[], children: string[]) => Object.fromEntries(matchRecords([lone], [{ key: 'f', kind: 'FAM', xref: '@F9@', partners, children }], people))
    expect(find(['p'], ['e', 'x'])).toEqual({ f: 'L' })
    expect(find(['m'], ['e'])).toEqual({})
    expect(find(['p'], ['x'])).toEqual({})
  })

  it('ne suit pas un identifiant donné à un autre acte', () => {
    const act = (key: string, xref: string, label: string, content = label): MatchableRecord => ({ key, kind: 'SOUR', xref, label, content })
    const link = (before: MatchableRecord[], after: MatchableRecord[]) => Object.fromEntries(matchRecords(before, after, new Map()))
    const [one, two] = [act('A', '@S1@', 'Naissance de Jean'), act('B', '@S2@', 'Mariage de Pierre')]
    // Un acte ajouté en tête décale tous les suivants.
    expect(link([one, two], [act('x', '@S1@', 'Recensement'), act('a', '@S2@', 'Naissance de Jean'), act('b', '@S3@', 'Mariage de Pierre')])).toEqual({ a: 'A', b: 'B' })
    expect(link([one], [act('x', '@S1@', 'Recensement')])).toEqual({})
    expect(link([one], [act('a', '@S1@', 'Naissance de Jean', 'cote corrigée')])).toEqual({ a: 'A' })
    expect(link([one], [act('a', '@S1@', 'Naissance de Jehan')])).toEqual({ a: 'A' })
    // Deux copies du même contenu gardent chacune la leur.
    expect(link([act('A', '@S1@', 'x'), act('B', '@S2@', 'x')], [act('b', '@S2@', 'x'), act('a', '@S1@', 'x')])).toEqual({ a: 'A', b: 'B' })
  })
})
