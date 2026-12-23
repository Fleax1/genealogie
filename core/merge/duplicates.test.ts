import { describe, expect, it } from 'vitest'
import { indexTree, type CompactFamily, type CompactPerson } from '../tree/compact.ts'
import { concernsPair, findDuplicates, keyOfPair, orderPair, readPair, sortDuplicates, splitDuplicates } from './duplicates.ts'

type Shape = Partial<CompactPerson> & { born?: string; died?: string; at?: number }
const one = (id: number, name: string, { born, died, at, ...more }: Shape = {}): CompactPerson => {
  const [given = '', surname = ''] = name.split('/')
  return { id, given: given.trim(), surname, ...(born && { birth: { date: born, ...(at !== undefined && { place: at }) } }), ...(died && { death: { date: died } }), ...more }
}
const home = (id: number, partners: number[], children: number[] = []): CompactFamily => ({ id, partners, children })
const find = (people: CompactPerson[], families: CompactFamily[] = []) => findDuplicates(indexTree({ importedAt: 0, people, families, places: ['Testigny', 'Bourg-Modèle'] }))
const pairs = (...args: Parameters<typeof find>) => find(...args).map(({ key }) => key)

describe('doublons probables', () => {
  it('rapproche deux fiches de même nom, nées le même jour', () => {
    const [found] = find([one(1, 'Jean /Témoin', { born: '12 MAR 1802' }), one(2, 'Jean /Témoin', { born: '12 MAR 1802' }), one(3, 'Jean /Témoin', { born: '4 JUN 1840' })])
    expect(found).toMatchObject({ key: '1-2', personIds: [1, 2], isLikely: true })
    expect(found!.reasons).toEqual(['Même nom', 'Nés le même jour'])
  })

  it('ne rapproche pas deux homonymes que rien d’autre ne relie', () => {
    expect(pairs([one(1, 'Jean /Témoin'), one(2, 'Jean /Témoin')])).toEqual([])
    expect(pairs([one(1, 'Jean /Témoin', { born: '1802' }), one(2, 'Jean /Témoin', { born: '1802' })])).toEqual([])
    expect(pairs([one(1, 'Jean /Témoin', { born: 'ABT 1802' }), one(2, 'Jean /Témoin', { born: '1804' })])).toEqual([])
  })

  it('« après » n’est jamais une date commune, mais peut contredire', () => {
    expect(pairs([one(1, 'Jean /Témoin', { born: 'AFT 1802' }), one(2, 'Jean /Témoin', { born: 'AFT 1802' })])).toEqual([])
    const spouses = [one(5, 'Anne /Fictif'), one(6, 'Anne /Fictif')]
    const couples = [home(10, [1, 5]), home(11, [2, 6])]
    expect(pairs([one(1, 'Jean /Témoin', { born: 'AFT 1850' }), one(2, 'Jean /Témoin', { born: '1802', died: '1840' }), ...spouses], couples)).not.toContain('1-2')
  })

  it('une même année et un même lieu, ou un même décès, suffisent à en parler', () => {
    const [found] = find([one(1, 'Jean /Témoin', { born: '1802', at: 0 }), one(2, 'Jean /Témoin', { born: 'MAR 1802', at: 0 })])
    expect(found).toMatchObject({ isLikely: false, reasons: ['Même nom', 'Nés la même année', 'Nés au même endroit'] })
    expect(pairs([one(1, 'Jean /Témoin', { died: '4 MAY 1850' }), one(2, 'Jean /Témoin', { died: '4 MAY 1850' })])).toEqual(['1-2'])
  })

  it('entend le même nom écrit autrement, et un prénom en moins', () => {
    const found = find([one(1, 'Jean Baptiste /Lefèvre', { born: '12 MAR 1802' }), one(2, 'Jean /Lefebvre', { born: '12 MAR 1802' })])
    expect(found[0]!.reasons).toEqual(['Noms proches', 'Nés le même jour'])
    expect(pairs([one(1, 'Marie Jeanne /Témoin', { born: '12 MAR 1802' }), one(2, 'Marie Anne /Témoin', { born: '12 MAR 1802' })])).toEqual([])
  })

  it('reconnaît une personne à ses proches, même sans aucune date', () => {
    const people = [one(1, 'Jean /Témoin'), one(2, 'Anne /Fictif'), one(3, 'Jean /Témoin'), one(4, 'Anne /Fictif')]
    const found = find(people, [home(10, [1, 2]), home(11, [3, 4])])
    expect(found.map(({ key, reasons }) => [key, reasons])).toEqual([
      ['1-3', ['Même nom', 'Conjoint du même nom']], ['2-4', ['Même nom', 'Conjoint du même nom']],
    ])
    // Le même conjoint, une seule fiche.
    expect(find([one(1, 'Jean /Témoin'), one(2, 'Anne /Fictif'), one(3, 'Anne /Fictif')], [home(10, [1, 2]), home(11, [1, 3])])[0]!.reasons).toEqual(['Même nom', 'Même conjoint'])
  })

  it('rapproche une épouse sans nom de famille de celle dont le nom est connu', () => {
    const people = [one(1, 'Jean /Témoin'), one(2, 'Anne /Fictif'), one(3, 'Anne /')]
    expect(find(people, [home(10, [1, 2]), home(11, [1, 3])])[0]).toMatchObject({ key: '2-3', reasons: ['Noms proches', 'Même conjoint'] })
    // Sans proche commun, un prénom seul ne dit rien.
    expect(pairs([one(1, 'Anne /Fictif', { born: '1802' }), one(2, 'Anne /', { born: '1802' })])).toEqual([])
  })

  it('un enfant qui reprend le prénom d’un aîné mort n’est pas un doublon', () => {
    const parents = [one(1, 'Pierre /Témoin'), one(2, 'Anne /Fictif')]
    const siblings = (first: Shape, second: Shape) => pairs([...parents, one(3, 'Jean /Témoin', first), one(4, 'Jean /Témoin', second)], [home(10, [1, 2], [3, 4])])
    expect(siblings({ born: '1802' }, { born: '1805' })).toEqual([])
    expect(siblings({ died: '1803' }, { born: '1805' })).toEqual([])
    expect(siblings({ born: '12 MAR 1802' }, { born: '1802' })).toEqual(['3-4'])
    // Deux sœurs, Marie et Marie Jeanne.
    expect(pairs([...parents, one(3, 'Marie /Témoin'), one(4, 'Marie Jeanne /Témoin')], [home(10, [1, 2], [3, 4])])).toEqual([])
  })

  it('écarte ce qui se contredit : sexe, dates, parents, vies qui ne se croisent pas', () => {
    const same = { born: '12 MAR 1802' }
    expect(pairs([one(1, 'Claude /Témoin', { ...same, sex: 'M' }), one(2, 'Claude /Témoin', { ...same, sex: 'F' })])).toEqual([])
    expect(pairs([one(1, 'Jean /Témoin', { ...same, died: '1850' }), one(2, 'Jean /Témoin', { ...same, died: '1870' })])).toEqual([])
    const parents = [one(3, 'Pierre /Témoin'), one(4, 'Louis /Témoin')]
    expect(pairs([one(1, 'Jean /Témoin', same), one(2, 'Jean /Témoin', same), ...parents], [home(10, [3], [1]), home(11, [4], [2])])).toEqual([])
  })

  it('un même couple avec quelques années d’écart reste à regarder', () => {
    const spouses = [one(3, 'Anne /Fictif'), one(4, 'Anne /Fictif')]
    const couples = [home(10, [1, 3]), home(11, [2, 4])]
    const found = (born: string) => find([one(1, 'Jean /Témoin', { born: '1802' }), one(2, 'Jean /Témoin', { born }), ...spouses], couples).find(({ key }) => key === '1-2')
    expect(found('1805')).toMatchObject({ gaps: ['Dates de naissance différentes'] })
    expect(found('1820')).toBeUndefined()
  })

  it('un enfant du même nom, mais d’un autre conjoint, ne rapproche pas deux homonymes', () => {
    const people = (spouse: string) => [one(1, 'Jean /Témoin', { born: '1802' }), one(2, 'Jean /Témoin', { born: '1802' }), one(3, 'Anne /Fictif'), one(4, spouse), one(5, 'Rose /Témoin'), one(6, 'Rose /Témoin')]
    const homes = [home(10, [1, 3], [5]), home(11, [2, 4], [6])]
    expect(pairs(people('Zoé /Modèle'), homes)).not.toContain('1-2')
    expect(pairs(people('Anne /'), homes)).toContain('1-2')
  })

  it('un père et son fils, un couple, une personne et son aïeul ne sont jamais proposés', () => {
    const born = { born: 'ABT 1802' }
    const people = [one(1, 'Jean /Témoin', born), one(2, 'Jean /Témoin', born), one(3, 'Jean /Témoin', born), one(4, 'Rose /Modèle'), one(5, 'Rose /Modèle'), one(6, 'Rose /Modèle')]
    expect(pairs(people, [home(10, [1, 4], [2]), home(11, [2, 5], [3]), home(12, [3, 6])])).not.toEqual(expect.arrayContaining(['1-2']))
    expect(pairs(people, [home(10, [1, 4], [2]), home(11, [2, 5], [3]), home(12, [3, 6])])).toEqual([])
    expect(pairs([one(1, 'Dominique /Témoin', { born: '12 MAR 1802' }), one(2, 'Dominique /Témoin', { born: '12 MAR 1802' })], [home(10, [1, 2])])).toEqual([])
  })

  it('ignore une personne masquée', () => {
    expect(pairs([one(1, 'Jean /Témoin', { born: '12 MAR 1802', isHidden: true }), one(2, 'Jean /Témoin', { born: '12 MAR 1802' })])).toEqual([])
  })

  it('reste rapide quand tout le monde porte le même nom', () => {
    const people = Array.from({ length: 4000 }, (_, index) => one(index + 1, 'Jean /Témoin', { born: `${1 + (index % 28)} MAR ${1600 + (index % 300)}` }))
    const start = performance.now()
    find(people)
    expect(performance.now() - start).toBeLessThan(5000)
  })
})

describe('file des doublons', () => {
  const people = [
    one(1, 'Jean /Témoin', { born: '12 MAR 1802' }), one(2, 'Jean /Témoin', { born: '12 MAR 1802' }),
    one(3, 'Louis /Modèle', { born: '4 MAY 1870' }), one(4, 'Louis /Modèle', { born: '4 MAY 1870' }),
    one(5, 'Rose /Fictif', { born: '1870', at: 0 }), one(6, 'Rose /Fictif', { born: '1870', at: 0 }),
  ]
  const found = find(people)

  it('les plus sûrs d’abord, puis les ancêtres les plus proches', () => {
    expect(sortDuplicates(found).map(({ key }) => key)).toEqual(['1-2', '3-4', '5-6'])
    expect(sortDuplicates(found, { numbers: new Map([[4, [2n]], [2, [8n]]]) }).map(({ key }) => key)).toEqual(['3-4', '1-2', '5-6'])
  })

  it('les parents passent avant leurs enfants : une fois réunis, ils ne laissent qu’un couple', () => {
    const family = [
      one(1, 'Jean /Témoin', { born: '4 MAY 1830' }), one(2, 'Jean /Témoin', { born: '4 MAY 1830' }),
      one(3, 'Pierre /Témoin'), one(4, 'Pierre /Témoin'), one(5, 'Anne /Fictif'), one(6, 'Anne /Fictif'),
    ]
    const list = find(family, [home(10, [3, 5], [1]), home(11, [4, 6], [2])])
    expect(sortDuplicates(list, { numbers: new Map([[1, [1n]], [3, [2n]], [5, [3n]]]) }).map(({ key }) => key)).toEqual(['3-4', '5-6', '1-2'])
  })

  it('met à part les paires jugées différentes', () => {
    const { open, distinct } = splitDuplicates(found, [[1, 2], [8, 9]])
    expect([open.length, distinct.map(({ key }) => key)]).toEqual([2, ['1-2']])
    expect(concernsPair(found[0]!, (id) => id === 2)).toBe(true)
  })

  it('lit une paire venue de l’écran, toujours dans le même ordre', () => {
    expect(readPair([7, 3])).toEqual([3, 7])
    expect(keyOfPair([3, 7])).toBe('3-7')
    for (const wrong of [[3], [3, 3], [3, '7'], [0, 3], null, [1, 2, 3]]) expect(readPair(wrong)).toBeUndefined()
  })
})

describe('quelle fiche reste', () => {
  const tree = (families: CompactFamily[]) => indexTree({ importedAt: 0, people: [1, 2, 3].map((id) => one(id, 'Jean /Témoin')), families })
  it('la racine, sinon celle qui a le plus de proches, sinon la plus ancienne', () => {
    expect(orderPair(tree([]), [1, 2])).toEqual([1, 2])
    expect(orderPair(tree([home(9, [2], [3])]), [1, 2])).toEqual([2, 1])
    expect(orderPair(tree([home(9, [2], [3])]), [1, 2], 1)).toEqual([1, 2])
    expect(orderPair(tree([]), [1, 2], 2)).toEqual([2, 1])
  })
})
