import { describe, expect, it } from 'vitest'
import { indexTree, relativesOf, shownParents, type CompactFamily } from './compact.ts'

const person = (id: number) => ({ id, given: `P${id}`, surname: 'Fictif' })
const treeOf = (families: CompactFamily[], births: Record<number, string> = {}) =>
  indexTree({
    importedAt: 1, families,
    people: Array.from({ length: 12 }, (_, index) => ({ ...person(index + 1), ...(births[index + 1] && { birth: { date: births[index + 1]! } }) })),
  })
const relatives = (id: number, families: CompactFamily[], births: Record<number, string> = {}) => {
  const { parents, unions, siblings, halfSiblings } = relativesOf(treeOf(families, births), id)
  const ids = (list: { id: number }[]) => list.map((one) => one.id)
  return {
    parents: parents.map(({ people, ...rest }) => ({ ...rest, people: ids(people) })),
    unions: unions.map(({ partners, children, ...rest }) => ({ ...rest, partners: ids(partners), children: ids(children) })),
    siblings: ids(siblings),
    halfSiblings: ids(halfSiblings),
  }
}

describe('relativesOf', () => {
  const families: CompactFamily[] = [
    { id: 100, partners: [1, 2], children: [3, 4], married: '1825' },
    { id: 101, partners: [1, 5], children: [6] },
    { id: 102, partners: [3, 7], children: [8] },
    { id: 103, partners: [3], children: [9] },
  ]

  it('donne parents, unions, enfants, fratrie et demi-fratrie', () => {
    expect(relatives(3, families)).toEqual({
      parents: [{ familyId: 100, people: [1, 2] }],
      unions: [
        { familyId: 102, partners: [7], children: [8] },
        { familyId: 103, partners: [], children: [9] },
      ],
      siblings: [4],
      halfSiblings: [6],
    })
    expect(relatives(1, families).unions).toMatchObject([{ married: '1825', partners: [2] }, { partners: [5] }])
  })

  it('distingue plusieurs filiations', () => {
    const adopted = [...families, { id: 104, partners: [10], children: [4, 11], pedigrees: { 4: 'ADOPTED' } }]
    expect(relatives(4, adopted)).toMatchObject({
      parents: [{ familyId: 100 }, { familyId: 104, people: [10], pedigree: 'ADOPTED' }],
      siblings: [3, 11],
      halfSiblings: [6],
    })
    expect(relatives(11, adopted).parents).toEqual([{ familyId: 104, people: [10] }])
  })

  it('dit qui adopte, sans changer la filiation de la mère', () => {
    // 4 est l'enfant de 1 et 2. 9, le second mari de 2, l'adopte seul.
    const home = { id: 105, partners: [9, 2], children: [4], pedigrees: { 4: 'ADOPTED' } }
    const ids = (list: readonly { id: number }[]) => list.map(({ id }) => id)
    const shown = (list: CompactFamily[]) => shownParents(relativesOf(treeOf(list), 4).parents).map(({ people }) => people.map(({ person, pedigree }) => [person.id, pedigree]))
    expect(shown([families[0]!, home])).toEqual([[[1, undefined], [2, undefined]], [[9, 'ADOPTED']]])
    // Sans l'autre filiation, la mère reste citée, sans être dite adoptive.
    expect(shown([{ ...home, adopters: { 4: [9] } }])).toEqual([[[9, 'ADOPTED'], [2, undefined]]])
    expect(shown([home])).toEqual([[[9, 'ADOPTED'], [2, 'ADOPTED']]])
    // L'événement peut dire que les deux adoptent.
    expect(shown([families[0]!, { ...home, adopters: { 4: [9, 2] } }])[1]).toEqual([[9, 'ADOPTED'], [2, 'ADOPTED']])
    expect(ids(relativesOf(treeOf([families[0]!, home]), 9).unions[0]!.adoptions![4]!)).toEqual([9])
    expect(relatives(1, [families[0]!, home]).unions[0]).not.toHaveProperty('adoptions')
  })

  it('range les enfants, la fratrie et la demi-fratrie par naissance', () => {
    const disordered: CompactFamily[] = [
      { id: 100, partners: [1, 2], children: [3, 4, 5, 6] },
      { id: 101, partners: [1, 7], children: [8, 9] },
    ]
    const births = { 3: '1810', 4: '12 MAR 1802', 5: 'ABT 1806', 8: '1822', 9: '1820' }
    expect(relatives(1, disordered, births).unions.map(({ children }) => children)).toEqual([[4, 5, 6, 3], [9, 8]])
    expect(relatives(5, disordered, births)).toMatchObject({ siblings: [4, 6, 3], halfSiblings: [9, 8] })
  })

  it('supporte une personne isolée ou qui est son propre parent', () => {
    expect(relatives(12, families)).toEqual({ parents: [], unions: [], siblings: [], halfSiblings: [] })
    expect(relatives(12, [{ id: 105, partners: [12], children: [12] }])).toMatchObject({
      parents: [{ people: [12] }], unions: [{ children: [12] }], siblings: [], halfSiblings: [],
    })
  })
})
