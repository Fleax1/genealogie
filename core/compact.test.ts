import { describe, expect, it } from 'vitest'
import { indexTree, relativesOf, type CompactFamily } from './compact.ts'

const person = (id: number) => ({ id, given: `P${id}`, surname: 'Fictif' })
const relatives = (id: number, families: CompactFamily[]) => {
  const { parents, unions, siblings, halfSiblings } = relativesOf(
    indexTree({ importedAt: 1, people: Array.from({ length: 12 }, (_, index) => person(index + 1)), families }),
    id,
  )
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

  it('supporte une personne isolée ou qui est son propre parent', () => {
    expect(relatives(12, families)).toEqual({ parents: [], unions: [], siblings: [], halfSiblings: [] })
    expect(relatives(12, [{ id: 105, partners: [12], children: [12] }])).toMatchObject({
      parents: [{ people: [12] }], unions: [{ children: [12] }], siblings: [], halfSiblings: [],
    })
  })
})
